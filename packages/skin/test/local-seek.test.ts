import { expect, test } from 'bun:test';
import { canSeekLocally } from '../src/widgets/player/local-seek';

const plan = { sessionId: 'watch', sourceGeneration: 3, seekGeneration: 2, selectedPathId: 'hls' };
const facts = {
  sessionId: 'watch', sourceGeneration: 3, seekGeneration: 2, sourceId: 'hls',
  state: 'playing' as const, waiting: false, seekTarget: null,
  localSeekRanges: [{ start: 15, end: 60 }, { start: 65, end: 70 }],
};

test('VOD can skip forward or back within the current host range, even while paused', () => {
  expect(canSeekLocally(plan, facts, 20)).toBe(true);
  expect(canSeekLocally(plan, { ...facts, state: 'paused' }, 40)).toBe(true);
  expect(canSeekLocally(plan, facts, 65)).toBe(true);
});

test('unknown coverage, gaps, range ends and invalid targets use the normal seek route', () => {
  for (const target of [-1, 14, 60, 62, 70, Infinity, NaN]) {
    expect(canSeekLocally(plan, facts, target)).toBe(false);
  }
  expect(canSeekLocally(plan, { ...facts, localSeekRanges: undefined }, 30)).toBe(false);
  expect(canSeekLocally(plan, null, 30)).toBe(false);
});

test('coverage is valid only for settled playback of the same session, path and generations', () => {
  for (const changes of [{ sessionId: 'other' }, { seekGeneration: 1 }, { sourceGeneration: 2 },
    { sourceId: 'other' }, { waiting: true }, { seekTarget: 20 }, { state: 'loading' as const }]) {
    expect(canSeekLocally(plan, { ...facts, ...changes }, 30)).toBe(false);
  }
});
