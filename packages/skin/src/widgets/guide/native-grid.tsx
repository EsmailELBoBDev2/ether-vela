import { guideClockChannel, guideClockProgramme, guideRowById, guideRowIndex } from '@vela/core';
import { useGuideClockEpoch, useGuideMinute } from './clock';
import { nativeGuideChannels, nativeGuideLineup } from './native-data';
import { msg } from '@vela/core';
import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentType, type Ref } from 'react';
import { View, useWindowDimensions, type StyleProp, type ViewStyle } from 'react-native';
import { useGuideNavigation } from './focus';
import type { GridProps } from './grid';
import { rowDrawing, type RowDrawing } from './drawing';
import { RULER, minuteWidth, railWidth, rowHeight, programmeOverlapping } from './geometry';
import { guideDayAtMinute, programmeMinute, rowWindow, resolveTimeTarget, type TimeTarget } from './navigation';
import { startGuideFrames } from './diagnostics';
import { useRecordingMarks } from './recording';

interface TouchGuideStyle {
  nowList: boolean;
  small: boolean;
  phone: boolean;
  ruler: number;
  controlRadius: number;
  bottom: number;
  reduceMotion: boolean;
  fontScale: number;
  times: string;
  selectedChannel: string;
  selectedProgramme: string;
  colours: Record<string, string>;
  fonts: Record<string, string>;
  labels: { watch: string; details: string; top: string; guide: string };
  rows: { id: string; favourite: boolean; group: string; now: string; airing: boolean; progress: number; remaining: string; next: string; watch: string; empty: boolean; loading: boolean }[];
}

export type NativeGuideSurface = ComponentType<NativeGuideProps> & { touch?: boolean };

export interface NativeGuideProps {
  channels: ReturnType<typeof nativeGuideLineup>;
  data: { touch?: TouchGuideStyle; ticks: { minute: number; label: string; hour: boolean }[]; dayLabel: string; nowLabel: string; chrome: { background: string; surface: string; rail: string; railOn: string; separator: string; logo: string; ink: string; secondary: string; accent: string; now: string }; emptyLabel: string; rows: { id: string; name: string; number: string; logo: string; logoKey: string; cells: { id: string; at: number; span: number }[] }[];
    drawings: RowDrawing[]; minutes: number; scale: number; row: number; rail: number; now: number; startsAt: number };
  command: { serial: number; channel: string; minute: number; focus: boolean; align?: boolean };
  active: boolean;
  diagnostics: boolean;
  onWindow(event: { nativeEvent: { first: number; last: number; from: number; to: number; folded?: boolean } }): void;
  onProgramme(event: { nativeEvent: { channel: string; minute: number; press: boolean; id?: string; action?: 'watch' | 'top' | 'details' } }): void;
  /** Focus left the grid: for the toolbar, or (`navigation`) up from the first channel to the top bar. */
  onExit(event: { nativeEvent: { toolbar: boolean; navigation?: boolean } }): void;
  style?: StyleProp<ViewStyle>;
}

const surfaceStyle = { flex: 1, minHeight: 0 };

/** Native scrolling reports a bounded viewport; shared TS still owns data, tuning and selection. */
export function NativeGuideGrid(props: GridProps & { Surface: NativeGuideSurface; nowList?: boolean; nowHandle?: Ref<{ toTop(): void }> }) {
  const { model, rows, look, small, zoom, Surface } = props;
  const navigation = useGuideNavigation();
  const now = useGuideMinute(model.nowMinute);
  const epoch = useGuideClockEpoch();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const touch = Surface.touch === true, nowList = props.nowList === true;
  const { fontScale } = useWindowDimensions();
  const row = nowList ? Math.max(72, Math.ceil(24 + 48 * fontScale))
    : (props.compact && touch ? 44 : rowHeight(small, !touch, !!props.phone)) + (touch ? Math.ceil(Math.max(0, fontScale - 1) * 40) : 0);
  const rail = nowList ? 0 : railWidth(small || (touch && props.compact), !touch);
  const scale = minuteWidth(small, zoom, (measuredWidth || props.initialWidth) - rail);
  const [viewport, setViewport] = useState(() => {
    const first = nowList ? 0 : Math.max(0, guideRowIndex(rows, props.landing.channelId) - 1);
    return { first, last: first + 12, from: Math.max(0, props.landing.minute - 60), to: props.landing.minute + 240 };
  });
  const reportedWindow = useRef<typeof viewport | null>(null);
  const [command, setCommand] = useState({ serial: 0, channel: nowList ? rows[0]?.id ?? '' : props.landing.channelId || props.selected.channel, minute: props.landing.minute, focus: props.active && !touch, align: true });
  const latest = useRef(props); latest.current = props;
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSelection = useRef<{ channel: typeof rows[number]; programme: typeof rows[number]['programmes'][number] | null } | null>(null);
  const flushSelection = useCallback(() => {
    clearTimeout(selectionTimer.current); selectionTimer.current = undefined;
    const pending = pendingSelection.current; pendingSelection.current = null;
    if (pending) latest.current.onSelect(pending.channel, pending.programme);
  }, []);
  useEffect(() => () => clearTimeout(selectionTimer.current), []);
  const time = useRef(props.landing.minute);
  const origin = useRef(model.startsAt);
  useEffect(() => {
    if (origin.current !== undefined && model.startsAt !== undefined) time.current += (origin.current - model.startsAt) / 60000;
    origin.current = model.startsAt;
  }, [model.startsAt]);
  const waiting = useRef<TimeTarget | null>(null);
  const enter = (channel?: string, minute?: number, focus = !touch, align = false) => setCommand(old => ({ serial: old.serial + 1, channel: channel ?? (touch && !focus ? '' : latest.current.selected.channel), minute: minute ?? time.current, focus, align }));
  useEffect(() => {
    if (touch) return;
    navigation?.register('guide-native-grid', { target: { requestTVFocus: () => enter() }, nativeGrid: true });
    return () => navigation?.register('guide-native-grid', null);
  }, [navigation, touch]);
  useEffect(() => props.active ? startGuideFrames() : undefined, [props.active]);
  const landing = props.landing;
  useEffect(() => {
    if (nowList || !props.active || !landing.explicit || !landing.channelId) return;
    // The native view applies listing geometry asynchronously. Its first focus command can
    // arrive before a prepended day expands the native timeline and be clamped to the old end.
    const settle = setTimeout(() => {
      const visible = reportedWindow.current;
      if (!visible || landing.minute < visible.from || landing.minute >= visible.to)
        enter(landing.channelId, landing.minute);
    }, 750);
    return () => clearTimeout(settle);
  }, [props.active, landing.explicit, landing.channelId, landing.minute, model.startsAt]);
  const applyTime = () => {
    if (!waiting.current) return true;
    const target = resolveTimeTarget(waiting.current, model.dayStarts ?? {}, props.liveView().guide?.nowMinute ?? model.nowMinute, Math.max(30, viewport.to - viewport.from), model.minutes);
    if (!target) return false;
    waiting.current = null; time.current = target.minute; enter(undefined, target.minute, false); return true;
  };
  useEffect(() => { applyTime(); }, [model.dayStarts, now]);
  useImperativeHandle(props.handle, () => ({
    focusGrid: channel => enter(channel),
    restoreAfterPlayback(place) {
      const programme = guideRowById(rows, place.channel)?.programmes.find(candidate => candidate.id === place.programme);
      enter(place.channel, programme ? programmeMinute(programme, time.current) : undefined);
      return true;
    },
    leaveGrid() {},
    selectChannel(channel) { if (guideRowIndex(rows, channel) < 0) return false; enter(channel); return true; },
    jumpNow() { waiting.current = { kind: 'now', offset: 0 }; return applyTime(); },
    shift(hours) {
      if (waiting.current) { waiting.current.offset += hours * 60; applyTime(); return; }
      time.current = Math.max(0, Math.min(model.minutes - 1, viewport.from + hours * 60 + 60));
      enter(undefined, time.current, false);
      return guideDayAtMinute(model.dayStarts ?? {}, time.current);
    },
    jumpDay(day) { waiting.current = { kind: 'day', day, offset: 0 }; return applyTime(); },
    toTop() {
      const channel = rows[0];
      if (!channel) return;
      clearTimeout(selectionTimer.current); selectionTimer.current = undefined; pendingSelection.current = null;
      const now = props.liveView().guide?.nowMinute ?? model.nowMinute;
      // Not today yet (the day is still loading): the first channel now, once now is known.
      latest.current.onSelect(channel, now >= 0 ? programmeOverlapping(channel, now) ?? null : null);
      if (now < 0) { waiting.current = { kind: 'now', offset: 0 }; return; }
      waiting.current = null; time.current = now;
      enter(channel.id, now, false, true);
    },
  }));
  const top = () => nowList ? enter(rows[0]?.id, 0, false, true) : rewind();
  const rewind = () => {
    if (latest.current.liveView().guide?.nowMinute === -1) return;
    const channel = latest.current.rows[0];
    if (channel) {
      const now = latest.current.liveView().guide?.nowMinute ?? 0;
      latest.current.onSelect(channel, programmeOverlapping(channel, now) ?? null);
      enter(channel.id, now, false, true);
    }
  };
  useImperativeHandle(props.nowHandle, () => ({ toTop: top }));
  const topRef = useRef(top); topRef.current = top;
  const previousLineup = useRef<ReturnType<typeof nativeGuideLineup>>([]);
  const channels = useMemo(() => {
    const next = nativeGuideLineup(rows, previousLineup.current); previousLineup.current = next; return next;
  }, [rows]);
  const marks = useRecordingMarks();
  const data = useMemo(() => {
    const range = rowWindow(viewport.first, rows.length, Math.max(1, viewport.last - viewport.first), 12);
    const window = { from: Math.max(0, viewport.from - 60), to: Math.min(model.minutes, viewport.to + 60) };
    // The native viewport rounds out to half-hour slots. Its boundary labels can be
    // partially outside the ruler, so render only ticks known to fit within that window.
    const ticks = nowList ? [] : model.ticks.filter(tick => touch
      ? tick.minute >= window.from && tick.minute <= window.to
      : tick.minute > viewport.from && tick.minute < viewport.to - 30);
    const visible = rows.slice(range.start, range.end);
    const touchStyle: TouchGuideStyle | undefined = touch ? {
      nowList, small: small || props.compact, phone: !!props.phone, ruler: RULER, controlRadius: look.radiusControl, bottom: props.phone?.bottomInset ?? 0,
      reduceMotion: props.still, fontScale, times: props.phone?.times ?? '',
      selectedChannel: props.selected.channel, selectedProgramme: props.selected.programme,
      fonts: Object.fromEntries([400, 500, 600, 620, 640, 650, 680, 700, 750].map(w => [w, String(look.font(w).fontFamily ?? '')])),
      colours: { ruler: look.ruler, edge: look.edge, edgeStrong: look.edgeStrong, hour: look.hour, half: look.half,
        now: look.now, liveInk: look.liveInk, quiet: look.inkQuiet, secondary: look.inkSecondary, cell: look.cell,
        cellHover: look.cellHover, track: look.track, shadow: look.shadow, popover: look.ui.popover },
      labels: { watch: msg('live.watch'), details: msg('live.selectedProgramme'), top: msg('live.backToTop'),
        guide: msg(nowList ? 'live.onNow' : 'ui.programmeGuideUseArrowKeysToMoveAndEnterToWatch') },
      rows: visible.map(original => {
        const c = guideClockChannel(original, epoch);
        return { id: c.id, favourite: c.favorite, group: !c.listingsLoaded || c.listed ? c.group : msg('live.noListings'),
          now: c.now || (!c.listingsLoaded ? '' : msg(c.listed ? 'live.nothingNow' : 'live.noListings')),
          airing: !!c.now, progress: c.nowProgress, remaining: c.nowId ? c.nowRemaining : '', next: c.nextLabel,
          watch: msg('ui.watchChannel', { channel: c.name }),
          empty: c.listingsUnavailable === true || (c.listingsLoaded && !c.listed), loading: !c.listingsLoaded && !c.listingsUnavailable };
      }),
    } : undefined;
    return { touch: touchStyle, ticks, dayLabel: model.dayLabel, nowLabel: props.liveView().guide?.nowLabel ?? model.nowLabel, chrome: { background: look.page, surface: look.ui.raised, rail: look.rail, railOn: look.railOn, separator: look.hairline, logo: look.logoTile, ink: look.ink, secondary: look.inkQuiet, accent: look.accent, now: look.rulerNow }, emptyLabel: msg('live.noListings'), rows: nowList ? [] : nativeGuideChannels(visible, window.from, window.to),
      drawings: nowList ? [] : visible.map(c => rowDrawing(guideClockChannel(c, epoch),
        c.programmes.filter(p => p.at + p.span > window.from && p.at < window.to).map(p => guideClockProgramme(p, epoch)),
        scale, row, window, now, look, small, marks, touch)),
      minutes: model.minutes, scale, row, rail, now, startsAt: model.startsAt ?? Date.now() - model.nowMinute * 60000 };
  }, [rows, viewport, model.minutes, model.ticks, model.dayLabel, model.nowLabel, now, epoch, model.startsAt, scale, row, rail, look, small, marks, touch, nowList, fontScale, props.compact, props.phone, props.still, props.selected.channel, props.selected.programme]);
  const onWindow = useCallback(({ nativeEvent: v }: Parameters<NativeGuideProps['onWindow']>[0]) => {
    reportedWindow.current = v;
    setViewport(old => old.first === v.first && old.last === v.last && old.from === v.from && old.to === v.to ? old : v);
    const p = latest.current;
    const range = rowWindow(v.first, p.rows.length, v.last - v.first);
    if (v.folded !== undefined) p.phone?.onFold(v.folded);
    p.onVisible(p.rows.slice(range.start, range.end).map(c => c.id));
    if (!p.nowList) p.onRange(v.from - 120, v.to + 120);
  }, []);
  const onProgramme = useCallback(({ nativeEvent: e }: Parameters<NativeGuideProps['onProgramme']>[0]) => {
    const p = latest.current;
    if (e.action === 'top') { topRef.current(); return; }
    const channel = guideRowById(p.rows, e.channel); if (!channel) return;
    if (e.action === 'watch') { p.onWatch(channel.id); return; }
    time.current = e.minute;
    const programme = (e.id ? channel.programmes.find(p => p.id === e.id) : programmeOverlapping(channel, e.minute)) ?? null;
    if (e.id && !programme) return;
    navigation?.focused('guide-native-grid');
    p.onPreviewFocus(channel.id);
    pendingSelection.current = { channel, programme };
    if (e.press || e.action === 'details') flushSelection();
    else { clearTimeout(selectionTimer.current); selectionTimer.current = setTimeout(flushSelection, 250); }
    if (e.press) { if (programme) p.onPress(channel, programme); else if (!touch) p.onWatch(channel.id); }
  }, [navigation, flushSelection, touch]);
  const onExit = useCallback(({ nativeEvent: e }: Parameters<NativeGuideProps['onExit']>[0]) => {
    flushSelection();
    if (e.navigation) { navigation?.top(); return; }
    navigation?.blurred('guide-native-grid'); if (e.toolbar) navigation?.toolbar();
  }, [navigation, flushSelection]);
  return <View style={surfaceStyle} onLayout={event => setMeasuredWidth(event.nativeEvent.layout.width)}>
    <Surface channels={channels} diagnostics={process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1'} style={[surfaceStyle, { backgroundColor: look.page }]} data={data} command={command} active={props.active}
      onWindow={onWindow} onProgramme={onProgramme} onExit={onExit} />
  </View>;
}
