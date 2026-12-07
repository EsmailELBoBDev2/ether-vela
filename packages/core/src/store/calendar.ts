import type { CalendarEvent, CalendarQuery } from '../wire';
import { hasViewerCalendar } from '../adapter/capabilities';
import { VelaError } from '../adapter/errors';
import { calendarEventTarget, offersCalendar } from '../calendar';
import { calendarArtwork, type CalendarArtworkBox } from '../discovery/calendar-artwork';
import type { VelaState } from './index';
import type { Session } from './session';
import { failed, idle, loading, ready, type Loadable, type StateBox } from './state';

export type CalendarItem = CalendarEvent & { artwork?: (box: CalendarArtworkBox) => string | undefined; target: string };
interface CalendarPage { key: string; answer: Loadable<CalendarItem[]> }
export interface CalendarState { revision: number; page?: CalendarPage }
const emptyPage = idle<CalendarItem[]>();
export const initialCalendar: CalendarState = { revision: -1 };

export function calendarOffered(state: VelaState): boolean {
  return state.auth.phase === 'signed-in'
    && offersCalendar(state.auth.serverKind, { available: state.ownerFeatures?.calendarAvailable === true });
}

export const calendarQueryKey = ({ start, end, timezone, filter }: CalendarQuery): string =>
  JSON.stringify([start, end, timezone, filter]);

export function calendarPage(state: VelaState, key: string): Loadable<CalendarItem[]> {
  const page = state.calendar.revision === state.auth.revision ? state.calendar.page : undefined;
  return page?.key === key ? page.answer : emptyPage;
}

export class Calendar {
  private windowRead?: AbortController;

  constructor(private box: StateBox<VelaState>, private session: Session) {}

  read(query: CalendarQuery): () => void {
    this.windowRead?.abort();
    const controller = new AbortController();
    this.windowRead = controller;
    const cancel = () => controller.abort();
    const { auth: { revision } } = this.box.get();
    if (!calendarOffered(this.box.get())) return cancel;
    const epoch = this.session.epoch;
    const key = calendarQueryKey(query);
    const current = () => !controller.signal.aborted && epoch === this.session.epoch
      && revision === this.box.get().auth.revision && calendarOffered(this.box.get());
    const publish = (answer: Loadable<CalendarItem[]>) => this.box.update('calendar', () => ({ revision, page: { key, answer } }));
    const previous = calendarPage(this.box.get(), key);
    publish(loading(previous));
    void this.session.ready().then(async connection => {
      if (!current() || !hasViewerCalendar(connection.adapter)) return;
      const { events } = await connection.adapter.calendar(query, controller.signal);
      if (!current()) return;
      const images = await connection.images();
      if (!current()) return;
      publish(ready(events.map(event => ({
        ...event,
        artwork: event.title.artwork.some(ref => ref.sizes.some(size => size.url))
          ? (box: CalendarArtworkBox) => calendarArtwork(event.title.artwork, images, box)
          : undefined,
        target: calendarEventTarget(event),
      }))));
    }).catch(error => {
      if (!current()) return;
      publish(failed(error, previous));
      if (error instanceof VelaError && (error.status === 403 || error.status === 404)) void this.session.refreshOwnerFeatures();
    });
    return cancel;
  }
}
