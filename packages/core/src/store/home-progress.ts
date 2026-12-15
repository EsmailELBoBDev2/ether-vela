// Home observations are server cards only. A retained tail, optimistic edit or decorated hero
// may receive an accepted position but can never supply one.
import { recorded, watchedCard, type Watched } from '../discovery/progress';
import { withPlaybackDuration } from '../discovery/models';
import { duration, msg, percent } from '../i18n';
import type { Card, HomeModel, Row } from '../models';
import type { Change } from './watch-state';

type Place = Watched;
export interface Stop {
  origin: Watched;
  at: number;
  winner: Place;
  expires: number;
  requestedBatch?: number;
  settled?: number;
  accepted?: number;
}
export interface Mark {
  at: number;
  played: boolean;
  season?: Change['season'];
  protectedIds?: ReadonlySet<string>;
}

export const later = (a?: string, b?: string) => Date.parse(a ?? '') > Date.parse(b ?? '');
const date = (card: Card) => {
  const value = Date.parse(card.lastViewedAt ?? '');
  return Number.isFinite(value) ? value : -Infinity;
};

export function observations(rows: Row[], heroes: Card[] = [], own?: Watched) {
  const cards = new Map<string, Card>();
  function offer(card: Card) {
    const old = cards.get(card.id);
    if (!old || date(card) > date(old) || (date(card) === date(old) && own?.titleId === card.id &&
      recorded(card, own) && !recorded(old, own))) cards.set(card.id, card);
  }
  heroes.forEach(offer);
  for (const row of rows) row.items.forEach(offer);
  return cards;
}

export function place(card: Card): Place {
  return { ...watchedCard(card), played: card.played };
}

// After settlement a fresh read can update what older readers must preserve.
export function decide(stop: Stop, card: Card, start: number, own?: Watched): Place | undefined {
  if (stop.settled && start > stop.settled && start > (stop.accepted ?? 0)) return place(card);
  const { winner } = stop;
  if (later(card.lastViewedAt, winner.viewedAt)) return place(card);
  if (own === stop.origin && winner === own && !own.finished && recorded(card, own) &&
      card.progressSeconds >= own.positionSeconds && !later(own.viewedAt, card.lastViewedAt)) {
    return { ...place(card), viewedAt: card.lastViewedAt ?? own.viewedAt };
  }
  return winner;
}

export function affected(card: Card, id: string, change: Change): boolean {
  if (card.id === id) return true;
  if (change.played === undefined) return false;
  if (card.showId === id) return true;
  if (card.kind !== 'episode') return false;
  if (card.seasonId) return card.seasonId === id;
  return !!card.showId && change.season?.showId === card.showId && change.season.seasonNumber === card.seasonNumber &&
    (card.seasonNumber > 0 || !change.played);
}

// Match the same scope for pending projections, exclusions and progress.
export function latest(card: Card, marks: ReadonlyMap<string, Mark>) {
  let mark: Mark | undefined;
  for (const [id, candidate] of marks) {
    if ((!mark || candidate.at > mark.at) && !candidate.protectedIds?.has(card.id) && affected(card, id, candidate)) mark = candidate;
  }
  return mark;
}

function apply(card: Card, value: Place, reset: boolean) {
  const next = withPlaybackDuration(card, value.durationSeconds);
  const progressSeconds = value.finished ? 0 : value.positionSeconds;
  const played = value.finished || (value.played ?? card.played);
  const progressLabel = !reset && next.durationSeconds ? percent(Math.min(1, Math.max(0, progressSeconds / next.durationSeconds))) : '';
  const lastViewedAt = value.played === undefined ? value.viewedAt ?? card.lastViewedAt : value.viewedAt;
  return next.progressSeconds === progressSeconds && next.played === played && next.progressLabel === progressLabel &&
    next.lastViewedAt === lastViewedAt ? next : { ...next, played, progressSeconds, progressLabel, lastViewedAt };
}

export function project(model: HomeModel, start: number, stops: ReadonlyMap<string, Stop>,
  places: Map<string, Place>, marks: ReadonlyMap<string, Mark>, removed: ReadonlyMap<string, number>,
  listed?: (card: Card, mark: Mark) => boolean) {
  if (!places.size && !marks.size && !removed.size) return model;
  const targets = new Map<string, Card>();
  const reset = new Set<string>();
  const excluded = new Set<string>();
  const values = new Map(places);
  function draw(card: Card) {
    const mark = latest(card, marks);
    const id = card.id;
    if (mark && listed?.(card, mark)) return card;
    // A later stop can own the position. Only a later listing can admit the card.
    if (mark && mark.at > start) excluded.add(id);
    if (mark && mark.at > (stops.get(id)?.at ?? 0)) {
      if (mark.at <= start) return card;
      reset.add(id);
      values.set(id, { titleId: id, positionSeconds: 0, finished: false, played: mark.played });
    }
    const value = values.get(id);
    if (!value) return card;
    const result = apply(card, value, reset.has(id));
    targets.set(id, result);
    return result;
  }
  const hero = model.hero.map(draw);
  const rows = model.rows.map(row => {
    let items = row.items.map(draw);
    if (row.purpose === 'continue') items = items.filter(({ id }) => !excluded.has(id) &&
      (removed.get(id) ?? 0) <= start);
    return items.length === row.items.length && items.every((item, i) => item === row.items[i]) ? row : { ...row, items };
  });
  const heroActions = model.heroActions.map(action => {
    const id = action.targetId || action.heroId;
    const value = values.get(id);
    if (!value || action.action !== 'resume') return action;
    const card = targets.get(id);
    if (reset.has(id)) {
      const actionLabel = card?.kind === 'episode' && card.seasonNumberLabel && card.episodeNumberLabel
        ? msg('hero.action.playEpisode', { season: card.seasonNumberLabel, episode: card.episodeNumberLabel }) : msg('hero.action.play');
      return { ...action, action: 'play' as const, actionLabel, progress: 0, actionDetail: '' };
    }
    const total = value.durationSeconds ?? card?.durationSeconds ?? 0;
    const position = value.finished ? 0 : value.positionSeconds;
    const progress = total ? Math.min(1, Math.max(0, position / total)) : 0;
    const actionDetail = total > position ? msg('hero.detail.remaining', { time: duration(total - position) }) : '';
    return progress === action.progress && actionDetail === action.actionDetail ? action : { ...action, progress, actionDetail };
  });
  return rows.every((row, i) => row === model.rows[i]) && hero.every((card, i) => card === model.hero[i]) &&
    heroActions.every((action, i) => action === model.heroActions[i]) ? model : { ...model, rows, hero, heroActions };
}
