import { guideRowsBetween, type GuideChannel } from '@vela/core';
import { logoIdentity } from './logo';

/** Programme geometry crosses the bridge only for the retained time window. */
export function nativeGuideChannels(rows: GuideChannel[], from: number, to: number) {
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo), loaded: c.listingsLoaded,
    cells: c.programmes.filter(p => p.at + p.span > from && p.at < to).map(p => ({ id: p.id, at: p.at, span: p.span })) }));
}

const lineupRows = new WeakMap<ReturnType<typeof makeLineup>, GuideChannel[]>();

function makeLineup(rows: GuideChannel[]) {
  return rows.map(c => ({ id: c.id, name: c.name, number: c.number, logo: c.logo, logoKey: logoIdentity(c.id, c.logo) }));
}

/** Programme/cache updates must not resend the entire native channel rail. */
export function nativeGuideLineup(rows: GuideChannel[], previous: { id: string; name: string; number: string; logo: string; logoKey: string }[] = []) {
  const oldRows = lineupRows.get(previous);
  const changed = oldRows && guideRowsBetween(oldRows, rows);
  const same = (i: number) => {
    const row = rows[i]!, old = previous[i]!;
    return row.id === old.id && row.name === old.name && row.number === old.number && row.logo === old.logo;
  };
  const next = rows.length === previous.length &&
    (oldRows === rows || (changed ? [...changed].every(same) : rows.every((_, i) => same(i))))
    ? previous : makeLineup(rows);
  lineupRows.set(next, rows);
  return next;
}
