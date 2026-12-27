import { guideClockChannel, guideClockProgramme } from '@vela/core';
import { useGuideClockEpoch, useGuideMinute } from './clock';
import { nativeGuideChannels, nativeGuideIndex, nativeGuideLineup } from './native-data';
import { msg } from '@vela/core';
import { useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState, type ComponentType } from 'react';
import { Platform, View, findNodeHandle, type StyleProp, type ViewProps, type ViewStyle } from 'react-native';
import { GuideNativeFocus, useGuideNavigation } from './focus';
import type { GridProps } from './grid';
import { rowDrawing, type RowDrawing } from './drawing';
import { minuteWidth, railWidth, rowHeight, programmeOverlapping, RULER } from './geometry';
import { guideDayAtMinute, programmeMinute, rowWindow, resolveTimeTarget, type TimeTarget } from './navigation';
import { startGuideFrames } from './diagnostics';
import { useRecordingMarks } from './recording';

export interface NativeGuideProps {
  channels: ReturnType<typeof nativeGuideLineup>;
  data: { ticks: { minute: number; label: string; hour: boolean }[]; dayLabel: string; nowLabel: string; chrome: { background: string; surface: string; rail: string; railOn: string; separator: string; logo: string; ink: string; secondary: string; accent: string; now: string }; emptyLabel: string; rows: { id: string; name: string; number: string; logo: string; logoKey: string; cells: { id: string; at: number; span: number }[] }[];
    drawings: RowDrawing[];
    android?: { ruler: number; small: boolean; radius: number; logoRadius: number; font: string; mediumFont: string; boldFont: string; watch: string;
      colours: { ruler: string; cell: string; selected: string; track: string; hourLine: string; halfLine: string; nowLine: string; nowPill: string; nowInk: string; edge: string; edgeStrong: string } }; minutes: number; scale: number; row: number; rail: number; now: number; startsAt: number };
  command: { serial: number; channel: string; minute: number; focus: boolean; startsAt?: number };
  active: boolean;
  diagnostics: boolean;
  onWindow(event: { nativeEvent: { first: number; last: number; from: number; to: number } }): void;
  onProgramme(event: { nativeEvent: { channel: string; minute: number; press: boolean; focused?: boolean; startsAt?: number } }): void;
  /** Focus left the grid: for the toolbar, or (`navigation`) up from the first channel to the top bar. */
  onExit(event: { nativeEvent: { toolbar: boolean; navigation?: boolean } }): void;
  style?: StyleProp<ViewStyle>;
  onLayout?: ViewProps['onLayout'];
}

const android = Platform.OS === 'android' && Platform.isTV;
const surfaceStyle = { flex: 1, minHeight: 0 };

/** Native scrolling reports a bounded viewport; shared TS still owns data, tuning and selection. */
export function NativeGuideGrid(props: GridProps & { Surface: ComponentType<NativeGuideProps> }) {
  const { model, rows, look, small, zoom, Surface } = props;
  const navigation = useGuideNavigation();
  const now = useGuideMinute(model.nowMinute);
  const epoch = useGuideClockEpoch();
  const [measuredWidth, setMeasuredWidth] = useState(0);
  const row = rowHeight(small, true), rail = railWidth(small, true);
  const scale = minuteWidth(small, zoom, (measuredWidth || props.initialWidth) - rail);
  const previousLineup = useRef<{ rows: typeof rows; channels: ReturnType<typeof nativeGuideLineup> } | undefined>(undefined);
  const channels = useMemo(() => {
    const previous = previousLineup.current;
    const next = nativeGuideLineup(rows, previous?.channels, android, previous?.rows);
    previousLineup.current = { rows, channels: next };
    return next;
  }, [rows]);
  const setFocusTarget = useContext(GuideNativeFocus)?.setTarget;
  const onNativeLayout: NonNullable<NativeGuideProps['onLayout']> = useCallback(event => {
    const target = event.currentTarget;
    setFocusTarget?.(typeof target === 'number' ? target : findNodeHandle(target) ?? undefined);
  }, [setFocusTarget]);
  useEffect(() => android ? () => setFocusTarget?.(undefined) : undefined, [setFocusTarget]);
  const index = useMemo(() => nativeGuideIndex(channels), [channels]);
  const [viewport, setViewport] = useState(() => {
    const first = Math.max(0, (index.get(props.landing.channelId) ?? 0) - 1);
    return { first, last: android ? first + 12 : 12, from: Math.max(0, props.landing.minute - 60), to: props.landing.minute + 240 };
  });
  const reportedWindow = useRef<typeof viewport | null>(null);
  const [command, setCommand] = useState({ serial: 0, channel: props.landing.channelId || props.selected.channel, minute: props.landing.minute, focus: props.active, startsAt: android ? model.startsAt : undefined });
  const latest = useRef(props); latest.current = props;
  const rowIndex = useRef(index); rowIndex.current = index;
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingSelection = useRef<{ channel: typeof rows[number]; programme: typeof rows[number]['programmes'][number] | null } | null>(null);
  const flushSelection = useCallback(() => {
    clearTimeout(selectionTimer.current); selectionTimer.current = undefined;
    const pending = pendingSelection.current; pendingSelection.current = null;
    if (pending) latest.current.onSelect(pending.channel, pending.programme);
  }, []);
  useEffect(() => () => clearTimeout(selectionTimer.current), []);
  const time = useRef(props.landing.minute);
  const nativeChannel = useRef(props.landing.channelId);
  const origin = useRef(model.startsAt);
  useEffect(() => {
    if (origin.current !== undefined && model.startsAt !== undefined) time.current += (origin.current - model.startsAt) / 60000;
    origin.current = model.startsAt;
  }, [model.startsAt]);
  const waiting = useRef<TimeTarget | null>(null);
  const enter = (channel?: string, minute?: number, focus = true) => setCommand(old => ({ serial: old.serial + 1, channel: channel || (android && rowIndex.current.has(nativeChannel.current) ? nativeChannel.current : latest.current.selected.channel), minute: minute ?? time.current, focus, startsAt: android ? latest.current.model.startsAt : undefined }));
  useEffect(() => {
    navigation?.register('guide-native-grid', { target: { requestTVFocus: () => enter() }, nativeGrid: true });
    return () => navigation?.register('guide-native-grid', null);
  }, [navigation]);
  useEffect(() => props.active ? startGuideFrames() : undefined, [props.active]);
  const landing = props.landing;
  useEffect(() => {
    if (android || !props.active || !landing.explicit || !landing.channelId) return;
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
      const programme = rows[index.get(place.channel) ?? -1]?.programmes.find(candidate => candidate.id === place.programme);
      enter(place.channel, programme ? programmeMinute(programme, time.current) : undefined);
      return true;
    },
    leaveGrid() {},
    selectChannel(channel) { if (!index.has(channel)) return false; enter(channel); return true; },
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
      enter(channel.id, now, false);
    },
  }));
  const marks = useRecordingMarks();
  const data = useMemo(() => {
    const range = rowWindow(viewport.first, rows.length, Math.max(1, viewport.last - viewport.first), 12);
    const window = { from: Math.max(0, viewport.from - 60), to: Math.min(model.minutes, viewport.to + 60) };
    // The native viewport rounds out to half-hour slots. Its boundary labels can be
    // partially outside the ruler, so render only ticks known to fit within that window.
    const ticks = android ? model.ticks : model.ticks.filter(tick => tick.minute > viewport.from && tick.minute < viewport.to - 30);
    const visible = rows.slice(range.start, range.end);
    return { ticks, dayLabel: model.dayLabel, nowLabel: props.liveView().guide?.nowLabel ?? model.nowLabel, chrome: { background: look.page, surface: look.ui.raised, rail: look.rail, railOn: look.railOn, separator: look.hairline, logo: look.logoTile, ink: look.ink, secondary: look.inkQuiet, accent: look.accent, now: look.rulerNow }, emptyLabel: msg('live.noListings'), rows: nativeGuideChannels(visible, window.from, window.to, android ? { epoch } : undefined),
      ...(android && { android: { ruler: RULER, small, radius: look.radiusCell, logoRadius: 8,
        font: String(look.font(400).fontFamily ?? ''), mediumFont: String(look.font(620).fontFamily ?? ''),
        boldFont: String(look.font(680).fontFamily ?? ''), watch: msg('live.watch'),
        colours: { ruler: look.ruler, cell: look.cell, selected: look.cellHover, track: look.track,
          hourLine: look.hour, halfLine: look.half, nowLine: look.now, nowPill: look.now, nowInk: look.liveInk, edge: look.edge, edgeStrong: look.edgeStrong } } }),
      drawings: visible.map(c => rowDrawing(guideClockChannel(c, epoch),
        c.programmes.filter(p => p.at + p.span > window.from && p.at < window.to).map(p => guideClockProgramme(p, epoch)),
        scale, row, window, now, look, small, marks, android)),
      minutes: model.minutes, scale, row, rail, now, startsAt: model.startsAt ?? Date.now() - model.nowMinute * 60000 };
  }, [rows, viewport, model.minutes, model.ticks, model.dayLabel, model.nowLabel, now, epoch, model.startsAt, scale, row, rail, look, small, marks]);
  const onWindow = useCallback(({ nativeEvent: v }: Parameters<NativeGuideProps['onWindow']>[0]) => {
    reportedWindow.current = v;
    setViewport(old => old.first === v.first && old.last === v.last && old.from === v.from && old.to === v.to ? old : v);
    const p = latest.current;
    const range = rowWindow(v.first, p.rows.length, v.last - v.first);
    p.onVisible(p.rows.slice(range.start, range.end).map(c => c.id)); p.onRange(v.from - 120, v.to + 120);
  }, []);
  const onProgramme = useCallback(({ nativeEvent: e }: Parameters<NativeGuideProps['onProgramme']>[0]) => {
    const p = latest.current;
    const delta = e.startsAt !== undefined && p.model.startsAt !== undefined ? (e.startsAt - p.model.startsAt) / 60000 : 0;
    time.current = e.minute + delta;
    if (e.startsAt !== undefined) origin.current = p.model.startsAt;
    const channel = p.rows[rowIndex.current.get(e.channel) ?? -1]; if (!channel) return;
    nativeChannel.current = channel.id;
    const programme = programmeOverlapping(channel, time.current) ?? null;
    if (e.focused !== false) navigation?.focused('guide-native-grid');
    p.onPreviewFocus(channel.id);
    pendingSelection.current = { channel, programme };
    if (e.press) flushSelection();
    else { clearTimeout(selectionTimer.current); selectionTimer.current = setTimeout(flushSelection, 250); }
    if (e.press) { if (programme) p.onPress(channel, programme); else p.onWatch(channel.id); }
  }, [navigation, flushSelection]);
  const onExit = useCallback(({ nativeEvent: e }: Parameters<NativeGuideProps['onExit']>[0]) => {
    flushSelection();
    if (e.navigation) { navigation?.top(); return; }
    navigation?.blurred('guide-native-grid'); if (e.toolbar) navigation?.toolbar();
  }, [navigation, flushSelection]);
  return <View style={surfaceStyle} onLayout={event => setMeasuredWidth(event.nativeEvent.layout.width)}>
    <Surface channels={channels} diagnostics={process.env.EXPO_PUBLIC_VELA_GUIDE_DIAGNOSTICS === '1'} style={android ? surfaceStyle : [surfaceStyle, { backgroundColor: look.page }]} data={data} command={command} active={props.active}
      onLayout={android ? onNativeLayout : undefined} onWindow={onWindow} onProgramme={onProgramme} onExit={onExit} />
  </View>;
}
