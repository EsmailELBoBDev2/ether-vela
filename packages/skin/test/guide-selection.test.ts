import { expect, test } from 'bun:test';
import type { GuideChannel } from '@vela/core';
import { airingGuideRow } from '../src/widgets/guide/focus-selection';
import { programmeSelection } from '../src/widgets/guide/selection';

test('every airing selection opens full screen independently of the preview channel', () => {
  expect(programmeSelection(true)).toBe('watch');
});

test('future and ended programmes retain details without tuning', () => {
  expect(programmeSelection(false)).toBe('details');
});

test('a past programme the archive holds plays from the archive; Start over stays a panel action', () => {
  expect(programmeSelection(false, 'catchUp')).toBe('replay');
  expect(programmeSelection(true, 'startOver')).toBe('watch');
  expect(programmeSelection(false, '')).toBe('details');
});

test('an opening or Now can use another airing row when the preferred row has a known gap', () => {
  const rows = [
    { listingsLoaded: true, programmes: [{ at: 1437, span: 2 }] },
    { listingsLoaded: true, programmes: [{ at: 1440, span: 140 }] },
  ] as GuideChannel[];
  expect(airingGuideRow(rows, 0, 1470)).toBe(1);
  expect(airingGuideRow(rows, 1, 1532)).toBe(1);
  expect(airingGuideRow(rows, 0, 1600)).toBe(0);
  expect(airingGuideRow([{ ...rows[0]!, listingsLoaded: false }, rows[1]!], 0, 1470)).toBe(0);
});
