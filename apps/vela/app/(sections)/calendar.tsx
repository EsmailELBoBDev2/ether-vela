import { useCallback, useEffect, useMemo, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import { calendarFirstDay, calendarOffered, calendarPage, calendarQueryKey, calendarToday, calendarWindow, localeContext, type CalendarView } from '@vela/core';
import { useVelaState } from '@vela/core/react';
import type { CalendarFilter } from '@vela/protocol/types';
import { useReturnFocus, type SkinHost } from '@vela/skin';
import { CalendarWidget } from '@vela/skin/src/widgets/calendar';
import { screenArtWidth } from '../../src/data/platform';
import { useVela } from '../../src/vela';
import { useSectionFocus } from '../../src/section-focus';
import { preferences } from '../../src/data/preferences';
import { router } from '../../src/router';
import { switchSection } from '../../src/section-route';

export default function Calendar() {
  const { store, host: hostFor } = useVela();
  const active = useSectionFocus() === true;
  const available = useVelaState(calendarOffered);
  const homeSettled = useVelaState(state => !!state.home.value || state.home.load === 'failed');
  const viewer = useVelaState(state => JSON.stringify([state.auth.serverId, state.auth.viewerId]));
  const host = hostFor('calendar', 'calendar');

  useEffect(() => {
    if (active && homeSettled && !available) switchSection(options => router.dismissTo('/', options));
  }, [active, homeSettled, available]);

  return available && host ? <CalendarScreen key={viewer} host={host} viewer={viewer} remote={Platform.isTV} active={active} store={store} /> : null;
}

function CalendarScreen({ host, viewer, remote, active, store }: {
  host: SkinHost;
  viewer: string;
  remote: boolean;
  active: boolean;
  store: ReturnType<typeof useVela>['store'];
}) {
  useReturnFocus(active);
  const { scale: pixelRatio } = useWindowDimensions();
  const { timeZone: timezone, formatLocale } = localeContext();
  const firstDay = calendarFirstDay(formatLocale);
  const [now, setNow] = useState(Date.now);
  const today = calendarToday(now, timezone);
  const preference = `calendar.view:${viewer}`;
  const [view, setView] = useState<CalendarView>(() => {
    const saved = preferences.get(preference);
    return saved === 'month' ? 'month' : 'week';
  });
  const [anchor, setAnchor] = useState(today);
  const [filter, setFilter] = useState<CalendarFilter>('all');
  const [attempt, setAttempt] = useState(0);
  const window = useMemo(() => calendarWindow(anchor, view, firstDay), [anchor, view, firstDay]);
  const { start, end } = window;
  const query = useMemo(() => ({ start, end, timezone, filter }), [start, end, timezone, filter]);
  const key = calendarQueryKey(query);
  const answer = useVelaState(state => calendarPage(state, key));

  useEffect(() => {
    if (!active) return;
    void store.refreshOwnerFeatures();
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, [active, store]);
  useEffect(() => active ? store.calendar.read(query) : undefined, [store, active, query, attempt]);

  const changeView = useCallback((next: CalendarView) => {
    setView(next);
    void preferences.set(preference, next);
  }, [preference]);
  const open = useCallback((target: string) => host.dispatch('select', target), [host.dispatch]);
  const retry = useCallback(() => setAttempt(value => value + 1), []);

  return <CalendarWidget host={host} pixelRatio={pixelRatio} artWidth={screenArtWidth()} remote={remote} active={active} mode={view} window={window}
    anchor={anchor} today={today} filter={filter} answer={answer}
    locale={formatLocale} timezone={timezone} changeView={changeView} changePeriod={setAnchor}
    changeFilter={setFilter} open={open} retry={retry} />;
}
