import type * as V from '../../wire';
import type { Connection } from '../../adapter/connection';
import type { VelaState } from '../index';
import type { SeriesTracks } from '../series-tracks';

interface SeriesContext {
  sessionId: string;
  serverId: string;
  viewerId: string;
  titleId: string;
  showId?: string;
  connection: Connection;
}

/** Persists a deliberate track choice under the episode's series and the viewer that chose it. */
export class PlaybackTrackMemory {
  private context?: SeriesContext;

  constructor(
    private readonly state: () => VelaState,
    private readonly series?: Pick<SeriesTracks, 'rememberAudio' | 'rememberSubtitle'>,
  ) {}

  set(context: SeriesContext | undefined): void {
    this.context = context;
  }

  recover(next: SeriesContext): void {
    this.context = this.context ? { ...this.context, sessionId: next.sessionId, connection: next.connection } : next;
  }

  remember(plan: V.PlaybackPlan, kind: 'audio' | 'subtitle', trackId: string | null): void {
    const { sessionId } = plan;
    if (!this.series || this.context?.sessionId !== sessionId) return;
    const { serverId, viewerId, titleId, connection } = this.context;
    if (!viewerId) return;
    const track = kind === 'audio'
      ? (trackId ? plan.audioTracks.find(t => t.id === trackId) : undefined)
      : (trackId === null ? null : plan.subtitleTracks.find(t => t.id === trackId));
    if (track === undefined) return;
    const save = (showId: string) => {
      if (kind === 'audio') this.series!.rememberAudio(serverId, viewerId, showId, track as V.Track);
      else this.series!.rememberSubtitle(serverId, viewerId, showId, track as V.Track | null);
    };
    const showId = this.context.showId || this.cachedShowId(titleId);
    if (showId) {
      this.context.showId = showId;
      save(showId);
      return;
    }
    void connection.adapter.detail(titleId).then(detail => {
      if (detail.title.kind === 'episode' && detail.title.showId) {
        if (this.context?.sessionId === sessionId) this.context.showId = detail.title.showId;
        save(detail.title.showId);
      }
    }).catch(() => undefined);
  }

  /** Find an episode's showId from already-loaded state before making any network call. */
  cachedShowId(titleId: string): string | undefined {
    const state = this.state();
    const titles = state.titles ?? {};
    const own = titles[titleId]?.value?.title[0];
    if (own?.kind === 'episode' && own.showId) return own.showId;
    for (const entry of Object.values(titles)) {
      const detail = entry?.value;
      if (!detail) continue;
      const hit = detail.episodes.find(c => c.id === titleId && c.showId)
        ?? detail.nextUp?.find(c => c.id === titleId && c.showId);
      if (hit?.showId) return hit.showId;
    }
    const home = state.home?.value;
    if (home) {
      const hero = home.hero.find(c => c.id === titleId && c.showId);
      if (hero?.showId) return hero.showId;
      for (const row of home.rows) {
        const card = row.items.find(c => c.id === titleId && c.showId);
        if (card?.showId) return card.showId;
      }
    }
    const searchHit = state.search?.fast?.items?.find(c => c.id === titleId && c.showId)
      ?? state.search?.descriptive?.items?.find(c => c.id === titleId && c.showId);
    return searchHit?.showId || undefined;
  }
}
