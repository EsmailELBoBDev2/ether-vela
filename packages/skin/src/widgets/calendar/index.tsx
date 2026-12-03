import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { Pressable, ScrollView, StyleSheet, Text, TVFocusGuideView, View, type ViewStyle } from 'react-native';
import { CALENDAR_FILTERS, dateText, msg, number, parseDay, stepCalendar, type CalendarItem, type CalendarView, type calendarWindow, type Loadable } from '@vela/core';
import type { CalendarFilter } from '../../../../protocol/types';
import { barOffset } from '../../blocks/bar';
import { focusPressed, notePress, trackButton } from '../../escape';
import type { SkinHost } from '../../host';
import { resolveUi } from '../../resolve/ui';
import { SheetModal } from '../common/sheet-modal';
import { guideLook, type GuideLook } from '../guide/look';

interface Props {
  host: SkinHost;
  remote: boolean;
  active: boolean;
  mode: CalendarView;
  window: ReturnType<typeof calendarWindow>;
  anchor: string;
  today: string;
  filter: CalendarFilter;
  locale: string;
  timezone: string;
  answer: Loadable<CalendarItem[]>;
  changeView(value: CalendarView): void;
  changePeriod(date: string): void;
  changeFilter(value: CalendarFilter): void;
  open(target: string): void;
  retry(): void;
}

const noEvents: CalendarItem[] = [];
const modes = ['month', 'week'] as const;
type Look = GuideLook;

export function CalendarWidget(props: Props) {
  const { host, remote, active, mode, window, anchor, today, filter, locale, timezone, answer, open } = props;
  const { width, insets } = host.viewport;
  const look = useMemo(() => guideLook(resolveUi(host.doc.document.ui)), [host.doc.document.ui]);
  const scale = Math.max(0.63, Math.min(1.18, width / 980));
  const margin = Math.round(14 * scale);
  const gap = Math.max(2, Math.round(5 * scale));
  const top = barOffset(host.doc.document.slots?.shell, host.env.small, insets.top);
  const byDay = useMemo(() => {
    const days = new Map<string, CalendarItem[]>();
    for (const event of answer.value ?? noEvents) {
      const events = days.get(event.date);
      if (events) events.push(event);
      else days.set(event.date, [event]);
    }
    return days;
  }, [answer.value]);
  const weeks = useMemo(() => Array.from({ length: window.days.length / 7 },
    (_, index) => window.days.slice(index * 7, index * 7 + 7)), [window.days]);
  const [gridHeight, setGridHeight] = useState(0);
  const [sheetDay, setSheetDay] = useState<string | null>(null);
  const targetAfterSheet = useRef<string | null>(null);
  const showDay = useCallback((day: string) => setSheetDay(day), []);
  const closeDay = useCallback(() => setSheetDay(null), []);
  const openFromSheet = useCallback((target: string) => {
    targetAfterSheet.current = target;
    closeDay();
  }, [closeDay]);
  const afterSheet = useCallback(() => {
    const target = targetAfterSheet.current;
    targetAfterSheet.current = null;
    if (target) open(target);
  }, [open]);
  const crossYear = window.start.slice(0, 4) !== window.end.slice(0, 4);
  const weekDate: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: crossYear ? 'numeric' : undefined };
  const period = mode === 'month' ? dayText(locale, anchor, { month: 'long', year: 'numeric' }) : msg('calendar.range', {
    start: dayText(locale, window.start, weekDate),
    end: dayText(locale, window.end, weekDate),
  });
  const cellHeader = Math.ceil(25 * scale);
  const monthItemHeight = Math.ceil(27 * scale);
  // Each row gets an equal share of the measured grid. Reserve one item slot for the overflow button.
  const monthSlots = Math.max(0, Math.floor(((gridHeight - gap * (weeks.length - 1)) / weeks.length - cellHeader - 2 * gap - 2) / monthItemHeight));
  const controls = { look, remote, active: active && sheetDay === null, scale };
  const error = answer.load === 'failed';
  const message = error ? msg('calendar.error')
    : !answer.value ? msg('calendar.loading')
    : !byDay.size ? msg(filter === 'picks' ? 'calendar.emptyPicks' : 'calendar.empty') : undefined;
  const Region = remote ? TVFocusGuideView : View;
  const sheetLabel = sheetDay ? dayText(locale, sheetDay, { weekday: 'long', month: 'long', day: 'numeric' }) : '';

  return <View role="main" testID="calendar" style={{
    flex: 1, minHeight: 0, paddingTop: top, paddingBottom: insets.bottom + gap,
    paddingHorizontal: margin, backgroundColor: look.page,
  }}>
    <View style={{ flexShrink: 0, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: look.edge }}>
      <ScrollView horizontal focusable={false} showsHorizontalScrollIndicator={false} testID="calendar-toolbar"
        contentContainerStyle={{ flexGrow: 1, alignItems: 'center', columnGap: 14 * scale, paddingVertical: 6 * scale }}>
        <Text accessibilityRole="header" testID="calendar-period" numberOfLines={1} style={{
          ...look.display(), color: look.ink, fontSize: 25 * scale, flexShrink: 0,
        }}>{period}</Text>
        <View style={[styles.toolbarGroup, { backgroundColor: look.panel, borderColor: look.edge }]}>
          {modes.map(value => <Chip key={value} {...controls} selected={mode === value}
            label={msg(`calendar.${value}`)} onPress={() => props.changeView(value)} />)}
        </View>
        <View style={styles.toolbarGroup}>
          <Chip {...controls} label={msg('calendar.previous')} text="‹"
            onPress={() => props.changePeriod(stepCalendar(anchor, mode, -1))} />
          <Chip {...controls} label={msg('calendar.today')} onPress={() => props.changePeriod(today)} />
          <Chip {...controls} label={msg('calendar.next')} text="›"
            onPress={() => props.changePeriod(stepCalendar(anchor, mode, 1))} />
        </View>
        <View style={styles.toolbarGroup}>
          {(Object.keys(CALENDAR_FILTERS) as CalendarFilter[]).map(value => <Chip key={value} {...controls}
            label={msg(CALENDAR_FILTERS[value])} selected={filter === value} onPress={() => props.changeFilter(value)} />)}
        </View>
      </ScrollView>
    </View>
    {message ? <View style={{ paddingVertical: gap, gap, alignItems: 'flex-start' }}>
      <Text accessibilityLiveRegion="polite" style={{ ...look.font(550), fontSize: 14 * scale, color: look.inkSecondary }}>{message}</Text>
      {error ? <Chip {...controls} label={msg('calendar.retry')} onPress={props.retry} /> : null}
    </View> : null}
    <Region {...(remote && { autoFocus: true })} style={{ flex: 1, minHeight: 0, paddingTop: gap }}>
      {mode === 'week' ? <View testID="calendar-week" style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap }}>
        {window.days.map(day => <WeekColumn key={day} {...controls} locale={locale} timezone={timezone}
          day={day} today={day === today} events={byDay.get(day) ?? noEvents} gap={gap} open={open} />)}
      </View> : <>
        <View style={{ flexDirection: 'row', gap, paddingBottom: gap }}>
          {window.days.slice(0, 7).map(day => <Text key={day} numberOfLines={1} style={{
            flex: 1, textAlign: 'center', ...look.font(650), fontSize: 14 * scale, color: look.inkSecondary,
          }}>{dayText(locale, day, { weekday: 'short' })}</Text>)}
        </View>
        <View testID="calendar-month" style={{ flex: 1, minHeight: 0, gap }}
          onLayout={event => setGridHeight(event.nativeEvent.layout.height)}>
          {weeks.map(week => <View key={week[0]} style={{ flex: 1, minHeight: 0, flexDirection: 'row', gap }}>
            {week.map(day => <MonthCell key={day} {...controls} day={day} today={day === today}
              outside={day.slice(0, 7) !== anchor.slice(0, 7)} events={byDay.get(day) ?? noEvents}
              gap={gap} locale={locale} cellHeader={cellHeader} itemHeight={monthItemHeight} slots={monthSlots}
              showDay={showDay} open={open} />)}
          </View>)}
        </View>
      </>}
    </Region>
    <SheetModal open={sheetDay !== null} onRequestClose={closeDay} onClosed={afterSheet}
      dismissOnBackdrop still={host.env.still} scrim={look.shadow}>
      {sheetDay !== null ? <View role="dialog" accessibilityViewIsModal accessibilityLabel={sheetLabel}
        testID="calendar-day-sheet" pointerEvents="box-none" style={styles.sheetFrame}>
        <View style={{ width: '100%', maxWidth: 580 * scale, maxHeight: '85%', flexShrink: 1, padding: 14 * scale,
          gap: 10 * scale, borderRadius: look.radiusPanel, borderWidth: 1, borderColor: look.edgeStrong, backgroundColor: look.panel }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap, justifyContent: 'space-between' }}>
            <Text accessibilityRole="header" style={{ ...look.display(), flexShrink: 1, fontSize: 26 * scale, color: look.ink }}>{sheetLabel}</Text>
            <Chip {...controls} active={active} label={msg('calendar.closeDay')} text="×" onPress={closeDay} />
          </View>
          <ScrollView focusable={false} style={{ flexGrow: 0, flexShrink: 1 }}
            contentContainerStyle={{ gap, paddingBottom: gap }}>
            {(byDay.get(sheetDay) ?? noEvents).map(event => <EventCard key={event.id} {...controls} active={active}
              event={event} locale={locale} timezone={timezone} open={openFromSheet} sheet />)}
          </ScrollView>
        </View>
      </View> : null}
    </SheetModal>
  </View>;
}

type Controls = { look: Look; remote: boolean; active: boolean; scale: number };

function dayText(locale: string, date: string, options: Intl.DateTimeFormatOptions) {
  return dateText(locale, { ...options, timeZone: 'UTC' }, parseDay(date));
}

function dayLabel(locale: string, day: string, today: boolean) {
  const date = dayText(locale, day, { weekday: 'long', month: 'long', day: 'numeric' });
  return today ? msg('calendar.todayDate', { date }) : date;
}

function Control({ look, active, remote, label, selected, onPress, style, testID, children }: Controls & {
  label: string; selected?: boolean; onPress(): void; style: ViewStyle; testID?: string; children: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const outline = useRef<ComponentRef<typeof View>>(null);
  useLayoutEffect(() => {
    if (!active) outline.current?.setNativeProps({ style: { opacity: 0 } });
  }, [active]);
  const focus = (on: boolean) => {
    if (remote) outline.current?.setNativeProps({ style: { opacity: on && active ? 1 : 0 } });
    else setFocused(on);
  };
  const button = useRef<ComponentRef<typeof Pressable> | null>(null);
  const register = useCallback((target: ComponentRef<typeof Pressable> | null) => {
    button.current = target;
    return testID ? trackButton(target, testID) : undefined;
  }, [testID]);
  const press = () => {
    if (testID) notePress(button.current, testID);
    focusPressed(button.current);
    onPress();
  };
  return <Pressable ref={register} testID={testID} accessibilityRole="button" accessibilityLabel={label}
    accessibilityState={selected === undefined ? undefined : { selected }}
    focusable={active} tabIndex={active ? 0 : -1} onPress={press}
    onFocus={() => focus(true)} onBlur={() => focus(false)}
    // A static remote style keeps Pressable from updating its own focus state. Only the outline
    // changes, without scheduling animation work or synchronizing animated props back to React.
    style={remote ? style : ({ pressed }) => [style, focused && active && {
      borderColor: selected ? look.onAccent : look.accent,
    }, pressed && styles.pressed]}>
    {children}
    {remote ? <View ref={outline} collapsable={false} pointerEvents="none" style={[StyleSheet.absoluteFill, {
      opacity: 0, borderWidth: 2, borderColor: selected ? look.ink : look.accent, borderRadius: style.borderRadius,
    }]} /> : null}
  </Pressable>;
}

function Chip({ label, text, selected, onPress, ...controls }: Controls & {
  label: string; text?: string; selected?: boolean; onPress(): void;
}) {
  const { look, scale } = controls;
  return <Control {...controls} label={label} selected={selected} onPress={onPress} style={{
    flexShrink: 0, minWidth: 30 * scale, minHeight: Math.max(32, 34 * scale), paddingHorizontal: 9 * scale,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderRadius: look.radiusControl,
    borderColor: selected ? look.accent : look.edge, backgroundColor: selected ? look.accent : look.control,
  }}><Text numberOfLines={1} style={{
    ...look.font(700), color: selected ? look.onAccent : look.ink, fontSize: text ? 21 * scale : Math.max(11, 13 * scale),
  }}>{text ?? label}</Text></Control>;
}

const WeekColumn = memo(function WeekColumn({ day, today, events, locale, timezone, gap, open, ...controls }: Controls & {
  day: string; today: boolean; events: CalendarItem[]; locale: string; timezone: string; gap: number; open(target: string): void;
}) {
  const { look, scale } = controls;
  return <View testID={`calendar-day-${day}`} style={{
    flex: 1, minWidth: 0, minHeight: 0, borderWidth: 1, borderRadius: look.radiusCell,
    borderColor: today ? look.accent : look.edge, backgroundColor: today ? look.ruler : look.panel,
  }}>
    <View accessibilityRole="header" accessibilityLabel={dayLabel(locale, day, today)} style={{
      paddingVertical: 5 * scale, alignItems: 'center', gap: 2 * scale,
      borderBottomWidth: StyleSheet.hairlineWidth, borderColor: look.edge,
    }}>
      <Text numberOfLines={1} style={{ ...look.font(650), fontSize: Math.max(10, 14 * scale), color: look.inkSecondary }}>
        {dayText(locale, day, { weekday: 'short' })}
      </Text>
      <Text style={{
        ...look.font(800), color: today ? look.onAccent : look.ink, fontSize: 16 * scale,
        borderRadius: 10 * scale, overflow: 'hidden', backgroundColor: today ? look.accent : 'transparent', paddingHorizontal: 6 * scale,
      }}>{dayText(locale, day, { day: 'numeric' })}</Text>
    </View>
    {events.length > 0 ? <ScrollView testID="calendar-events" focusable={false} style={styles.dayScroll} contentContainerStyle={{ gap, padding: gap }}>
      {events.map(event => <EventCard key={event.id} {...controls} event={event} locale={locale} timezone={timezone} open={open} />)}
    </ScrollView> : null}
  </View>;
});

const MonthCell = memo(function MonthCell({ day, today, outside, events, locale, gap, cellHeader, itemHeight, slots, showDay, open, ...controls }: Controls & {
  day: string; today: boolean; outside: boolean; events: CalendarItem[]; locale: string; gap: number;
  cellHeader: number; itemHeight: number; slots: number; showDay(day: string): void; open(target: string): void;
}) {
  const { look, scale } = controls;
  const shown = events.length <= slots ? events.length : Math.max(0, slots - 1);
  const more = events.length - shown;
  const date = dayText(locale, day, { day: 'numeric' });
  const style = { height: cellHeader, borderWidth: 1, borderColor: 'transparent', borderRadius: look.radiusCell,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: gap } as const;
  const items = <>
    <Text numberOfLines={1} style={{ ...look.font(770), fontSize: 15 * scale,
      color: today ? look.accent : outside ? look.inkQuiet : look.ink }}>{date}</Text>
    {more > 0 && slots === 0 ? <Text style={{ ...look.font(750), fontSize: 10 * scale, color: look.accent }}>
      {msg('calendar.moreCount', { count: number(more) })}
    </Text> : null}
  </>;
  const inspect = () => showDay(day);
  return <View style={{
    flex: 1, minWidth: 0, minHeight: 0, overflow: 'hidden', padding: gap,
    borderWidth: 1, borderRadius: look.radiusCell, borderColor: today ? look.accent : look.edge,
    backgroundColor: today ? look.ruler : outside ? look.page : look.panel,
  }}>
    {events.length ? <Control {...controls} testID={`calendar-day-${day}`}
      label={dayLabel(locale, day, today)} style={style} onPress={inspect}>{items}</Control> : <View style={style}>{items}</View>}
    {events.slice(0, shown).map(event => <MonthEvent key={event.id} {...controls} event={event} height={itemHeight} open={open} />)}
    {more > 0 && slots > 0 ? <Control {...controls} testID={`calendar-more-${day}`}
      label={msg('calendar.more', { count: number(more) })} onPress={inspect}
      style={{ height: itemHeight, flexShrink: 0, borderWidth: 1, borderColor: 'transparent', borderRadius: look.radiusCell,
        justifyContent: 'center', paddingHorizontal: gap }}>
      <Text numberOfLines={1} style={{ ...look.font(750), fontSize: Math.max(9, 12 * scale), color: look.accent }}>
        {msg('calendar.moreCount', { count: number(more) })}
      </Text>
    </Control> : null}
  </View>;
});

function eventName(event: CalendarItem) {
  return event.show?.name ?? event.title.name;
}

const MonthEvent = memo(function MonthEvent({ event, height, open, ...controls }: Controls & {
  event: CalendarItem; height: number; open(target: string): void;
}) {
  const { look, scale } = controls;
  const title = eventName(event);
  return <Control {...controls} testID={`calendar-chip-${event.id}`} label={title} onPress={() => open(event.target)} style={{
    height, flexShrink: 0, flexDirection: 'row', alignItems: 'center', gap: 3 * scale, paddingHorizontal: 2 * scale,
    borderWidth: 1, borderColor: look.edge, borderRadius: 5 * scale, backgroundColor: look.control,
  }}>
    {event.artwork ? <Image source={event.artwork} recyclingKey={event.id} style={{
      width: '20%', maxWidth: 23 * scale, aspectRatio: 1.1, borderRadius: 3,
    }} /> : null}
    <Text numberOfLines={2} style={{ flex: 1, ...look.font(650), color: look.ink,
      fontSize: Math.max(8, 12 * scale), lineHeight: Math.max(8, 12 * scale) }}>{title}</Text>
  </Control>;
});

const EventCard = memo(function EventCard({ event, locale, timezone, open, sheet, ...controls }: Controls & {
  event: CalendarItem; locale: string; timezone: string; open(target: string): void; sheet?: boolean;
}) {
  const { look, scale } = controls;
  const title = eventName(event);
  const episode = event.season == null ? '' : event.episode == null
    ? msg('calendar.season', { season: number(event.season) })
    : msg('calendar.episode', { season: number(event.season), episode: number(event.episode) });
  const air = event.airAt ? Date.parse(event.airAt) : NaN;
  const time = Number.isFinite(air) ? dateText(locale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }, air, 'minute') : '';
  const availability = msg(event.available ? 'calendar.available' : 'calendar.upcoming');
  const watched = event.watched ? msg('calendar.watched') : '';
  const badges = (event.badges ?? []).map(badge => ['new', 'premiere', 'finale'].includes(badge) ? msg(`calendar.badge.${badge}`) : badge);
  const label = [title, episode, event.episodeName, time, availability, watched, ...badges].filter(Boolean).join(', ');
  const details = sheet ? [time, availability, watched, ...badges].filter(Boolean).join(' · ') : time;
  return <Control {...controls} testID={`calendar-event-${event.id}`} label={label} onPress={() => open(event.target)}
    style={{ borderWidth: 1, borderColor: look.edge, borderRadius: look.radiusTile, flexShrink: 0,
      overflow: 'hidden', backgroundColor: look.control, flexDirection: sheet ? 'row' : 'column',
      ...(sheet && { alignItems: 'center', padding: 6 * scale, gap: 10 * scale }) }}>
    {event.artwork ? <Image source={event.artwork} recyclingKey={event.id} contentFit="cover" style={{
      width: sheet ? 96 * scale : '100%', aspectRatio: 1.7, backgroundColor: look.logoTile,
      ...(sheet && { borderRadius: look.radiusCell }),
    }} /> : null}
    <View style={{ ...(sheet && { flex: 1 }), padding: 3 * scale, gap: 3 * scale }}>
      <Text numberOfLines={4} style={{ ...look.font(750), color: look.ink, fontSize: Math.max(9, 15 * scale) }}>{title}</Text>
      {episode ? <Text numberOfLines={1} style={{ ...look.font(650), color: look.inkSecondary, fontSize: Math.max(9, 12 * scale) }}>
        {sheet && event.episodeName ? `${episode} · ${event.episodeName}` : episode}
      </Text> : null}
      {details ? <Text numberOfLines={sheet ? 2 : 1} style={{
        ...look.font(600), color: event.available ? look.accent : look.inkSecondary, fontSize: Math.max(9, 11 * scale),
      }}>{details}</Text> : null}
      {!sheet ? <View accessibilityElementsHidden style={{ flexDirection: 'row', gap: 3 * scale, alignItems: 'center' }}>
        <View style={{ height: 4, width: 4, borderRadius: 2, backgroundColor: event.available ? look.accent : look.inkQuiet }} />
        {event.watched ? <Text style={{ ...look.font(700), color: look.inkSecondary, fontSize: 11 * scale }}>✓</Text> : null}
      </View> : null}
    </View>
  </Control>;
});

const styles = StyleSheet.create({
  dayScroll: { flex: 1, minHeight: 0 },
  toolbarGroup: { flexDirection: 'row', alignItems: 'center', gap: 2, flexShrink: 0, borderRadius: 20 },
  pressed: { opacity: 0.82 },
  sheetFrame: { flex: 1, padding: 12, alignItems: 'center', justifyContent: 'center' },
});
