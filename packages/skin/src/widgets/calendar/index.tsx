import { memo, useCallback, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { Pressable, ScrollView, Text, TVFocusGuideView, View, type ViewStyle } from 'react-native';
import { CALENDAR_FILTERS, dateText, msg, number, parseDay, stepCalendar, type CalendarItem, type CalendarView, type calendarWindow, type Loadable } from '@vela/core';
import type { CalendarFilter } from '../../../../protocol/types';
import { focusPressed, notePress, trackButton } from '../../escape';
import type { SkinHost } from '../../host';
import { hasFlowHeader } from '../../resolve/inherit';
import { resolveUi } from '../../resolve/ui';
import { guideLook, type GuideLook } from '../guide/look';

interface Props {
  host: SkinHost;
  remote: boolean;
  touch: boolean;
  pointer: boolean;
  active: boolean;
  mode: CalendarView;
  window: ReturnType<typeof calendarWindow>;
  anchor: string;
  selected: string;
  today: string;
  filter: CalendarFilter;
  locale: string;
  timezone: string;
  answer: Loadable<CalendarItem[]>;
  changeView(value: CalendarView): void;
  changePeriod(date: string): void;
  selectDay(date: string): void;
  changeFilter(value: CalendarFilter): void;
  open(target: string): void;
  retry(): void;
}

type Look = GuideLook;
const noEvents: CalendarItem[] = [];
const modes = ['month', 'week'] as const;

export function CalendarWidget(props: Props) {
  const { host, remote, touch, pointer, active, mode, window, anchor, selected, today, filter, locale, timezone, answer } = props;
  const { width, insets } = host.viewport;
  const look = useMemo(() => guideLook(resolveUi(host.doc.document.ui)), [host.doc.document.ui]);
  const margin = Math.round(Math.max(16, Math.min(58, width * 0.038)));
  const compact = width < 650;
  const ContentRegion = remote ? TVFocusGuideView : View;
  const inline = !remote && width >= (touch && !pointer ? 840 : 760);
  const top = hasFlowHeader(host.doc.document.slots?.shell) ? 0 : insets.top + (remote ? 84 : host.env.small ? 108 : 68);
  const pending = answer.load === 'idle' || answer.load === 'loading' && !answer.value;
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const event of answer.value ?? noEvents) {
      const day = map.get(event.date) ?? [];
      day.push(event);
      map.set(event.date, day);
    }
    return map;
  }, [answer.value]);
  const agendaDate = remote && !byDay.has(selected) ? (byDay.keys().next().value ?? selected) : selected;
  const agenda = byDay.get(agendaDate) ?? noEvents;
  const weeks = useMemo(() => Array.from({ length: window.days.length / 7 },
    (_, index) => window.days.slice(index * 7, index * 7 + 7)), [window.days]);
  const label = (date: string, options: Intl.DateTimeFormatOptions) => dayText(locale, date, options);
  const period = mode === 'month'
    ? label(anchor, { month: 'long', year: 'numeric' })
    : msg('calendar.range', {
      start: label(window.start, { month: 'short', day: 'numeric', ...(window.start.slice(0, 4) !== window.end.slice(0, 4) ? { year: 'numeric' } : {}) }),
      end: label(window.end, { month: 'short', day: 'numeric', year: 'numeric' }),
    });
  return <ScrollView role="main" testID="calendar" style={{ flex: 1, backgroundColor: look.page }}
    contentContainerStyle={{ paddingTop: top, paddingBottom: insets.bottom + 40 }}>
    <View style={{ width: '100%', maxWidth: 1720, alignSelf: 'center', paddingHorizontal: margin, gap: compact ? 16 : 22 }}>
      <View style={{ overflow: 'hidden', borderRadius: look.radiusPanel, borderWidth: 1, borderColor: look.edge }}>
        <LinearGradient colors={[look.aura, look.panel, look.page]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{
          gap: compact ? 14 : 18, paddingHorizontal: compact ? 15 : 24, paddingVertical: compact ? 15 : 21,
        }}>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: remote ? 'flex-start' : 'space-between', columnGap: 16, rowGap: 8 }}>
            <Text accessibilityRole="header" style={{ ...look.font(700), color: look.accent, fontSize: remote ? 16 : 12, letterSpacing: 1.6, textTransform: 'uppercase' }}>{msg('calendar.title')}</Text>
            <View style={{ flexDirection: 'row', gap: 3, padding: 3, borderRadius: look.radiusControl + 3, backgroundColor: look.panel, borderWidth: 1, borderColor: look.edge }}>
              {modes.map(value => <Chip key={value} look={look} remote={remote} active={active} selected={mode === value}
                label={msg(`calendar.${value}`)} onPress={() => props.changeView(value)} />)}
            </View>
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: remote ? 'flex-start' : 'space-between', columnGap: 12, rowGap: 10 }}>
            <Text accessibilityRole="header" testID="calendar-period" style={{ ...look.display(), flexShrink: 1, fontSize: remote ? 40 : compact ? 27 : 42, color: look.ink }}>{period}</Text>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              <Chip look={look} active={active} remote={remote} label={msg('calendar.previous')} text="‹"
                onPress={() => props.changePeriod(stepCalendar(anchor, mode, -1))} />
              <Chip look={look} active={active} remote={remote} label={msg('calendar.today')} onPress={() => props.changePeriod(today)} />
              <Chip look={look} active={active} remote={remote} label={msg('calendar.next')} text="›"
                onPress={() => props.changePeriod(stepCalendar(anchor, mode, 1))} />
            </View>
          </View>
        </LinearGradient>
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
        {(Object.keys(CALENDAR_FILTERS) as CalendarFilter[]).map(value => <Chip key={value} look={look} active={active} remote={remote}
          label={msg(CALENDAR_FILTERS[value])} selected={filter === value} onPress={() => props.changeFilter(value)} />)}
      </View>
      <ContentRegion {...(remote && { autoFocus: true })} style={{ gap: compact ? 16 : 22 }}>
        <View style={{ gap: 4 }}>
          <View style={{ flexDirection: 'row', gap: 4 }}>
            {weeks[0]?.map(day => <Text key={day} style={{ ...look.font(650), flex: 1, textAlign: 'center', color: look.inkSecondary, paddingBottom: 6, fontSize: remote ? 15 : 12 }}>
              {label(day, { weekday: compact && !remote ? 'narrow' : 'short' })}
            </Text>)}
          </View>
          {weeks.map(week => <View key={week[0]} style={{ flexDirection: 'row', gap: 4 }}>
            {week.map(day => <DayCell key={day} day={day} look={look} today={day === today} selected={day === agendaDate}
              outside={mode === 'month' && day.slice(0, 7) !== anchor.slice(0, 7)}
              inline={inline} week={mode === 'week'} remote={remote} active={active} locale={locale}
              events={byDay.get(day) ?? noEvents} select={props.selectDay} open={props.open} />)}
          </View>)}
        </View>
        {pending ? <Status look={look} remote={remote} text={msg('calendar.loading')} />
          : answer.load === 'failed' ? <View style={{ gap: 10, alignItems: 'flex-start' }}>
            <Status look={look} remote={remote} text={msg('calendar.error')} />
            <Chip look={look} active={active} remote={remote} label={msg('calendar.retry')} onPress={props.retry} />
          </View>
          : !byDay.size ? <Status look={look} remote={remote} text={msg(filter === 'picks' ? 'calendar.emptyPicks' : 'calendar.empty')} />
          : <View style={{ gap: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={{ width: 3, height: 20, backgroundColor: look.accent, borderRadius: 2 }} />
              <Text accessibilityRole="header" style={{ ...look.font(700), color: look.ink, fontSize: remote ? 24 : 20 }}>
                {label(agendaDate, { weekday: 'long', month: 'long', day: 'numeric' })}
              </Text>
            </View>
            {agenda.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {agenda.map(event => <EventCard key={event.id} event={event} look={look} locale={locale} timezone={timezone}
                compact={compact && !remote} remote={remote} active={active} width={Math.min(width, 1720) - 2 * margin} open={props.open} />)}
            </View> : <Status look={look} remote={remote} text={msg('calendar.emptyDay')} />}
          </View>}
      </ContentRegion>
    </View>
  </ScrollView>;
}

function dayText(locale: string, date: string, options: Intl.DateTimeFormatOptions) {
  return dateText(locale, { ...options, timeZone: 'UTC' }, parseDay(date));
}

function Status({ look, remote, text }: { look: Look; remote: boolean; text: string }) {
  return <Text accessibilityLiveRegion="polite" style={{
    ...look.font(500), color: look.inkSecondary, padding: 18, fontSize: remote ? 19 : 15,
    borderRadius: look.radiusCell, backgroundColor: look.panel, borderWidth: 1, borderColor: look.edge,
  }}>{text}</Text>;
}

function Control({ look, active, selected, label, onPress, style, testID, children }: {
  look: Look;
  active: boolean;
  selected?: boolean;
  label: string;
  onPress(): void;
  style: ViewStyle;
  testID?: string;
  children: ReactNode;
}) {
  // Focus paint belongs to this one control. Moving the remote never changes the grid state.
  const [focused, setFocused] = useState(false);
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
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
    style={({ pressed }) => [style, focused && active && {
      zIndex: 1, borderColor: look.accent, transform: [{ scale: 1.025 }],
      boxShadow: `0px 3px 14px ${look.shadow}`,
    }, pressed && { opacity: 0.82 }]}>{children}</Pressable>;
}

function Chip({ look, active, remote, label, text, selected, onPress }: {
  look: Look; active: boolean; remote: boolean; label: string; text?: string; selected?: boolean; onPress(): void;
}) {
  return <Control look={look} active={active} label={label} selected={selected} onPress={onPress} style={{
    minWidth: remote ? 46 : 38, minHeight: remote ? 40 : 36, paddingHorizontal: remote ? 14 : 11,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
    borderColor: selected ? look.accent : look.edge, borderRadius: look.radiusControl,
    backgroundColor: selected ? look.accent : look.control,
  }}><Text style={{ ...look.font(700), color: selected ? look.onAccent : look.ink, fontSize: text ? 22 : remote ? 16 : 13 }}>{text ?? label}</Text></Control>;
}

const DayCell = memo(function DayCell({ day, look, today, selected, outside, inline, week, remote, active, locale, events, select, open }: {
  day: string; look: Look; today: boolean; selected: boolean; outside: boolean; inline: boolean; week: boolean;
  remote: boolean; active: boolean; locale: string; events: CalendarItem[];
  select(date: string): void; open(target: string): void;
}) {
  const canSelect = events.length > 0 || !remote && !outside;
  const label = dayText(locale, day, { weekday: 'long', month: 'long', day: 'numeric' });
  const fullLabel = today ? msg('calendar.todayDate', { date: label }) : label;
  const cell: ViewStyle = {
    flex: 1, minWidth: 0, minHeight: inline ? week ? 110 : 75 : remote ? week ? 62 : 46 : 42,
    borderRadius: look.radiusCell, borderWidth: 1, borderColor: selected ? look.liveEdge : today ? look.accent : look.edge,
    backgroundColor: selected ? look.ruler : outside ? look.page : look.panel, padding: inline ? 5 : 3,
    alignItems: inline ? 'stretch' : 'center', justifyContent: inline ? 'flex-start' : 'center', gap: 3,
  };
  const date = <View style={{ alignSelf: inline ? 'flex-start' : 'center', justifyContent: 'center',
    minWidth: remote ? 30 : 22, height: remote ? 30 : 22, borderRadius: 15,
    backgroundColor: today ? look.accent : 'transparent' }}>
    <Text style={{ ...look.font(today || selected ? 800 : 550),
      color: today ? look.onAccent : outside ? look.inkQuiet : look.ink, fontSize: remote ? 19 : 14, textAlign: 'center' }}>
      {dayText(locale, day, { day: 'numeric' })}
    </Text>
  </View>;
  const press = () => select(day);
  if (inline) {
    return <View style={cell}>
      {canSelect ? <Control look={look} active={active} label={fullLabel} selected={selected} onPress={press}
        style={{ borderWidth: 1, borderColor: 'transparent', borderRadius: 5, flexGrow: events.length ? 0 : 1 }}>{date}</Control> : date}
      {events.slice(0, week ? 3 : 1).map(event => <EventChip key={event.id} event={event} look={look} active={active} open={open} />)}
      {events.length > (week ? 3 : 1) ? <Text style={{ ...look.font(600), color: look.inkSecondary, paddingLeft: 4, fontSize: 11 }}>
        {msg('calendar.more', { count: number(events.length - (week ? 3 : 1)) })}
      </Text> : null}
    </View>;
  }
  const content = <>{date}<View style={{ flexDirection: 'row', gap: 3, height: 4 }}>
    {events.slice(0, 3).map(event => <View key={event.id} style={{ width: 4, height: 4, borderRadius: 2,
      backgroundColor: event.available ? look.accent : look.inkSecondary }} />)}
  </View></>;
  return canSelect
    ? <Control look={look} active={active} label={fullLabel} selected={selected} testID={`calendar-day-${day}`} onPress={press} style={cell}>{content}</Control>
    : <View style={cell}>{content}</View>;
});

function EventChip({ event, look, active, open }: { event: CalendarItem; look: Look; active: boolean; open(target: string): void }) {
  const name = event.show?.name ?? event.title.name;
  return <Control look={look} active={active} testID={`calendar-chip-${event.id}`} label={name} onPress={() => open(event.target)} style={{
    borderWidth: 1, borderColor: look.edge, borderRadius: 5, backgroundColor: look.control,
    padding: 2, gap: 5, flexDirection: 'row', alignItems: 'center', minWidth: 0,
  }}>
    {event.artwork ? <Image source={event.artwork} recyclingKey={event.id} style={{ width: 24, height: 21, borderRadius: 3 }} /> : null}
    <Text numberOfLines={1} style={{ ...look.font(650), color: look.ink, fontSize: 11, flex: 1 }}>{name}</Text>
  </Control>;
}

const EventCard = memo(function EventCard({ event, look, locale, timezone, compact, remote, active, width, open }: {
  event: CalendarItem; look: Look; locale: string; timezone: string;
  compact: boolean; remote: boolean; active: boolean; width: number; open(target: string): void;
}) {
  const name = event.show?.name ?? event.title.name;
  const numbering = event.season == null ? '' : event.episode == null
    ? msg('calendar.season', { season: number(event.season) })
    : msg('calendar.episode', { season: number(event.season), episode: number(event.episode) });
  const episode = event.kind === 'episode' ? [numbering, event.episodeName].filter(Boolean).join(' · ') : '';
  const air = event.airAt && Date.parse(event.airAt);
  const timestamp = air && Number.isFinite(air) ? dateText(locale, { timeZone: timezone, hour: 'numeric', minute: '2-digit' }, air, 'minute') : '';
  const status = msg(event.available ? 'calendar.available' : 'calendar.upcoming');
  const watched = event.watched ? msg('calendar.watched') : '';
  const badges = (event.badges ?? []).map(badge => ['new', 'premiere', 'finale'].includes(badge) ? msg(`calendar.badge.${badge}`) : badge);
  const meta = [status, timestamp, watched, ...badges].filter(Boolean);
  const columns = compact ? 1 : width < 950 ? 2 : 3;
  return <Control look={look} active={active} testID={`calendar-event-${event.id}`} label={[name, episode, ...meta].filter(Boolean).join(', ')}
    onPress={() => open(event.target)} style={{
      width: (width - (columns - 1) * 12) / columns, borderWidth: 1, borderColor: look.edge,
      backgroundColor: look.railOn, borderRadius: look.radiusTile, flexDirection: 'row', padding: 8, gap: 12,
    }}>
    <View style={{ width: compact ? 76 : remote ? 104 : 94, alignSelf: 'stretch', minHeight: remote ? 82 : 66,
      borderRadius: look.radiusCell, backgroundColor: look.logoTile, overflow: 'hidden' }}>
      {event.artwork ? <Image source={event.artwork} recyclingKey={event.id} contentFit="cover" style={{ flex: 1 }} /> : null}
    </View>
    <View style={{ flex: 1, minWidth: 0, gap: 4, paddingVertical: 4 }}>
      <Text numberOfLines={2} style={{ ...look.font(750), color: look.ink, fontSize: remote ? 19 : 16 }}>{name}</Text>
      {episode ? <Text numberOfLines={2} style={{ ...look.font(550), color: look.inkSecondary, fontSize: remote ? 15 : 13 }}>{episode}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 7, rowGap: 3 }}>
        <Text style={{ ...look.font(700), color: event.available ? look.accent : look.inkSecondary, fontSize: remote ? 14 : 11 }}>{status}</Text>
        {meta.slice(1).map((value, index) => <Text key={`${index}:${value}`} style={{ ...look.font(600), color: look.inkSecondary, fontSize: remote ? 14 : 11 }}>{value}</Text>)}
      </View>
    </View>
  </Control>;
});
