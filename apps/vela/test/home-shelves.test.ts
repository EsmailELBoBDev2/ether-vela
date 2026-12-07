import { expect, test } from 'bun:test';
import { card } from '../../../packages/core/src/discovery/models';
import { reconcileShelves } from '../../../packages/core/src/discovery/progress';
import type { HomeModel, Row } from '@vela/core';
import type { Title } from '@vela/protocol/types';
import { homeForNavigation } from '../src/navigation';

const item = (id: string, showId?: string, kind: Title['kind'] = 'episode', libraryId?: string) =>
  card({ id, name: id, summary: '', kind, showId, libraryId, artwork: [], genres: [] }, '');
const row = (purpose: Row['purpose'], items: Row['items'], id: string = purpose): Row => ({
  id, name: id, purpose, items, receipt: '', nextCursor: '', continuation: 'exhausted',
  previewOnFocus: false, presentation: '', layout: 'standard', personal: false,
});
const home = (rows: Row[]): HomeModel => ({
  viewer: 'Viewer', viewerAvatar: '', defaultSkinId: '', skins: [],
  hero: [], heroActions: [], heroPreviewIds: [], previews: [], rows, nextCursor: '',
  liveAvailable: false, libraryLiveAvailable: false, aiAvailable: false,
  descriptiveAvailable: false, trailerPreviewAvailable: false, screens: [], surfaces: [],
});

test('Home suppresses the same episode or show across Continue rows and keeps other cards in order', () => {
  const next = row('nextUp', [
    item('same-episode'), item('other-show', 'other'), item('later-episode', 'series'),
    item('no-show-id'), item('another-show', 'another'),
  ]);
  const continueEpisode = row('continue', [item('same-episode')]);
  const continueShow = row('continue', [item('earlier-episode', 'series')], 'another-continue');
  const recommended = row('recommendation', [item('later-episode', 'series')]);
  const source = home([next, continueEpisode, continueShow, recommended]);
  const shown = homeForNavigation(source, true)!;
  expect(shown.rows[0]?.items.map(value => value.id)).toEqual(['other-show', 'no-show-id', 'another-show']);
  expect(shown.rows.slice(1)).toEqual([continueEpisode, continueShow, recommended]);
  expect(source.rows[0]).toBe(next);
  expect(next.items).toHaveLength(5);
});

test('Home drops an emptied Next Up shelf and restores it after progress reconciliation', () => {
  const watching = row('continue', [item('resume', 'series')]);
  const next = row('nextUp', [item('next', 'series')]);
  const source = home([watching, next]);

  expect(homeForNavigation(source, true)?.rows).toEqual([watching]);
  const finished = reconcileShelves(source, [{ ...watching, items: [] }]);
  expect(homeForNavigation(finished, true)?.rows).toEqual([next]);

  const resumed = reconcileShelves(source, [row('continue', [item('another-episode', 'series')])]);
  expect(homeForNavigation(resumed, true)?.rows.map(value => value.purpose)).toEqual(['continue']);
});

test('an episode in a hidden library does not suppress the visible Home card', () => {
  const next = row('nextUp', [item('next', 'series', 'episode', 'visible')]);
  const source = home([row('continue', [item('resume', 'series', 'episode', 'hidden')]), next]);
  expect(homeForNavigation(source, true, ['hidden'])?.rows).toEqual([next]);
});
