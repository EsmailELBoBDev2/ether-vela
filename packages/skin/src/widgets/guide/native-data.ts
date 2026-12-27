import type { GuideChannel } from '@vela/core';
import { guideClockChannel } from '@vela/core';
import { logoIdentity } from './logo';

/** Programme geometry crosses the bridge only for the retained time window. */
export function nativeGuideChannels(rows: GuideChannel[], from: number, to: number, android?: { epoch?: number }) {
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo), loaded: c.listingsLoaded,
    ...(android && { android: nativeGuideRail(c, android.epoch) }),
    cells: c.programmes.filter(p => p.at + p.span > from && p.at < to).map(p => ({ id: p.id, at: p.at, span: p.span })) }));
}

/** Keep clock-dependent rail facts out of the lineup, which is shared across listing updates. */
export function nativeGuideRail(channel: GuideChannel, epoch?: number) {
  const clock = guideClockChannel(channel, epoch);
  return { favourite: channel.favorite, group: channel.group, listed: channel.listed,
    unavailable: Boolean(channel.listingsUnavailable), progress: clock.nowId ? clock.nowProgress : null };
}

export function nativeGuideIndex(lineup: readonly { id: string }[]): ReadonlyMap<string, number> {
  return new Map(lineup.map((channel, index) => [channel.id, index]));
}

/** Programme/cache updates must not resend the entire native channel rail. */
export function nativeGuideLineup(rows: GuideChannel[], previous: { id: string; name: string; number: string; logo: string; logoKey: string; group?: string; favourite?: boolean }[] = [], android = false) {
  if (rows.length === previous.length && rows.every((row, i) => {
    const old = previous[i]!;
    return row.id === old.id && row.name === old.name && row.number === old.number && row.logo === old.logo && (!android || row.group === old.group && row.favorite === old.favourite);
  })) return previous;
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo), ...(android && { group: c.group, favourite: c.favorite }) }));
}
