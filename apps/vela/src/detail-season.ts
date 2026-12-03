import type { Card, DetailModel } from '@vela/core';

export function seasonByKey(detail: DetailModel | undefined, key: string): Card | undefined {
  return key.startsWith('@number:')
    ? detail?.seasons.find(season => String(season.seasonNumber) === key.slice(8))
    : detail?.seasons.find(season => season.id === key);
}

/** A one-season show opens its episodes directly. The show answer can contain only a preview. */
export function inlineSeason(detail: DetailModel | undefined): string {
  return detail?.title[0]?.kind === 'show' && !detail.pending.includes('seasons') && detail.seasons.length === 1
    ? detail.seasons[0]!.id : '';
}

export function seriesDetail(detail: DetailModel | undefined, loaded: DetailModel | undefined, resume?: Card): DetailModel | undefined {
  const title = detail?.title[0];
  if (!detail || (title?.kind !== 'show' && title?.kind !== 'season')) return detail;
  const season = inlineSeason(detail);
  const episodes = loaded?.episodes ?? detail.episodes;
  const progress = resume ?? episodes.find(episode => episode.progressSeconds > 0 && !episode.played);
  const nextUp = detail.nextUp?.length ? detail.nextUp : progress ? [progress] : loaded?.nextUp ?? detail.nextUp;
  return {
    ...detail, episodes, nextUp,
    pending: season && loaded && !loaded.pending.includes('episodes')
      ? detail.pending.filter(part => part !== 'episodes') : detail.pending,
  };
}
