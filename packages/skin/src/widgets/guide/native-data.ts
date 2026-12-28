import * as core from '@vela/core';
import type { GuideChannel } from '@vela/core';
import { logoIdentity } from './logo';
import { prefetchRows } from './navigation';

/** Programme geometry crosses the bridge only for the retained time window. */
export function nativeGuideChannels(rows: GuideChannel[], from: number, to: number, android?: { epoch?: number }) {
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo), loaded: c.listingsLoaded, listed: c.listed, unavailable: Boolean(c.listingsUnavailable),
    ...(android && { android: nativeGuideRail(c, android.epoch) }),
    cells: c.programmes.filter(p => p.at + p.span > from && p.at < to).map(p => ({ id: p.id, at: p.at, span: p.span })) }));
}

/** Keep clock-dependent rail facts out of the lineup, which is shared across listing updates. */
export function nativeGuideRail(channel: GuideChannel, epoch?: number) {
  const clock = core.guideClockChannel(channel, epoch);
  return { favourite: channel.favorite, group: channel.group, listed: channel.listed,
    unavailable: Boolean(channel.listingsUnavailable), progress: clock.nowId ? clock.nowProgress : null };
}

const nativeIndices = new WeakMap<readonly { id: string }[], ReadonlyMap<string, number>>();

export function nativeGuideIndex(lineup: readonly { id: string }[]): ReadonlyMap<string, number> {
  let index = nativeIndices.get(lineup);
  if (!index) {
    const byId = new Map<string, number>();
    lineup.forEach((channel, position) => byId.set(channel.id, position));
    nativeIndices.set(lineup, index = byId);
  }
  return index;
}

/** Keep the first payload after a lineup replacement around the channel the native view is showing. */
export function nativeGuideWindowStart(window: { first: number; channel?: string }, index: ReadonlyMap<string, number>): number {
  return window.channel ? index.get(window.channel) ?? window.first : window.first;
}

/** Keep the Apple TV raster payload bounded and always include the visible viewport. */
export function appleGuidePaintRows(first: number, count: number, visible: number, direction: number) {
  const { start, end } = prefetchRows(first, count, visible, direction);
  const size = Math.min(64, end - start);
  const from = direction < 0 ? Math.min(first, end - size) : Math.max(start, Math.min(count, first + visible) - size);
  return { start: from, end: from + size };
}

/** Keep a tvOS row raster at the same origin across nearby focus steps. */
export function appleGuideDrawingWindow(viewport: { from: number; to: number }, minutes: number) {
  const bucket = 180;
  return {
    from: Math.max(0, Math.floor((viewport.from - 60) / bucket) * bucket),
    to: Math.min(minutes, Math.ceil((viewport.to + 60) / bucket) * bucket),
  };
}

/** Keep programme drawings on both sides, plus the native gesture's predicted edge. */
export function nativeTouchDrawingWindow(viewport: { from: number; to: number; requestedMinute?: number | null },
  minutes: number, wide = false) {
  const { from, to, requestedMinute } = viewport;
  const ahead = Math.min(120, to - from);
  const first = requestedMinute == null ? from : Math.min(from, Math.max(from - ahead, requestedMinute));
  const last = requestedMinute == null ? to : Math.max(to, Math.min(to + ahead, requestedMinute));
  const gutter = wide ? 120 : 60;
  return { from: Math.max(0, first - gutter), to: Math.min(minutes, last + gutter) };
}

/**
 * Query the same three-hour buckets while the finger and fling stay nearby.
 * Extend beyond the predicted edge and keep a bucket behind for a reversal.
 */
export function nativeTouchTimeRead(viewport: { from: number; to: number; requestedMinute?: number | null },
  drive: 'left' | 'right') {
  const { from, to, requestedMinute } = viewport;
  const left = Math.floor(Math.min(from, requestedMinute ?? from) / 180) * 180;
  const right = Math.ceil(Math.max(to, requestedMinute ?? to) / 180) * 180;
  return { from: left - (drive === 'left' ? 360 : 180), to: right + (drive === 'right' ? 360 : 180) };
}

type NativeChannel = { id: string; name: string; number: string; logo: string; logoKey: string; group?: string; favourite?: boolean };
type CompareGuideRows = (previous: readonly GuideChannel[], next: readonly GuideChannel[]) => Iterable<number> | undefined;

// Older hosts don't expose the projected lineup's shared basis. Use the exact
// metadata comparison for those hosts and for filters that produce ordinary arrays.
const compareGuideRows = (core as typeof core & { guideRowsBetween?: CompareGuideRows }).guideRowsBetween;

/** Programme/cache updates preserve the native lineup when the rail facts and order agree. */
export function nativeGuideLineup(rows: readonly GuideChannel[], previous: NativeChannel[] = [], android = false,
  previousRows?: readonly GuideChannel[], compare = compareGuideRows): NativeChannel[] {
  if (rows === previousRows) return previous;
  const matches = (row: GuideChannel, i: number) => {
    const old = previous[i]!;
    return row.id === old.id && row.name === old.name && row.number === old.number && row.logo === old.logo
      && (!android || row.group === old.group && row.favorite === old.favourite);
  };
  if (rows.length === previous.length) {
    const changed = previousRows && compare?.(previousRows, rows);
    if (changed) {
      let same = true;
      for (const i of changed) {
        if (!matches(rows[i]!, i)) { same = false; break; }
      }
      if (same) return previous;
    } else if (rows.every(matches)) return previous;
  }
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo),
    ...(android && { group: c.group, favourite: c.favorite }) }));
}

/** Add already-fetched forward and backward rows before the viewport catches up. */
export function nativeGuidePayloadRows(lineup: readonly GuideChannel[], source: readonly GuideChannel[],
  index: ReadonlyMap<string, number>, start: number, end: number, prefetch: boolean): GuideChannel[] {
  const window = lineup.slice(start, end).map(row => core.guideRowById(source, row.id) ?? row);
  if (!prefetch) return window;
  const listed = core.guideListedRows(source);
  if (!listed) return window;
  const ahead = 36;
  for (const at of listed) {
    const row = source[at]!;
    const position = index.get(row.id);
    if (position !== undefined && (position >= start - ahead && position < start ||
        position >= end && position < end + ahead) && row.programmes.length) window.push(row);
  }
  return window;
}

/** A superseded decoder input can be dropped. Only confirmed, stable rows may be omitted. */
export function nativeGuideRowUpdates(current: ReadonlyMap<string, string>, confirmed: ReadonlyMap<string, string>,
  pending: Iterable<ReadonlyMap<string, string>>): ReadonlyMap<string, string> {
  const changing = new Set<string>();
  for (const batch of pending) for (const [id, body] of batch) {
    if (body !== confirmed.get(id)) changing.add(id);
  }
  return new Map([...current].filter(([id, body]) => confirmed.get(id) !== body || changing.has(id)));
}

/** Remote navigation retains its selected row. Touch time commands leave the scrolled row in place. */
export function nativeGuideCommandChannel(channel: string | undefined, touch: boolean, selfDrawn: boolean, focus: boolean,
  current: string, selected: string, index: ReadonlyMap<string, number>): string {
  if (selfDrawn && !touch) return channel || (index.has(current) ? current : selected);
  return channel ?? (touch && !focus ? '' : selected);
}

export function nativeTouchChannelCount(count: number): string {
  return core.msg(`data.audioChannels.${core.plural(count)}`, { count: core.number(count) });
}
