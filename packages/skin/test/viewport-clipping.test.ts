import { expect, test } from 'bun:test';
import { homeViewportClipping, type FocusAwareClipping } from '../src/viewport-clipping';

const host: FocusAwareClipping = neighbours => ({ nativeID: String(neighbours), removeClippedSubviews: true });

test('lite Home asks the host for one native focus neighbour on each side', () => {
  expect(homeViewportClipping(true, true, host)).toEqual({ nativeID: '1', removeClippedSubviews: true });
});

test('other routes and hosts keep their usual scroll behaviour', () => {
  expect(homeViewportClipping(true, true)).toBeUndefined();
  expect(homeViewportClipping(true, false, host)).toBeUndefined();
  expect(homeViewportClipping(false, true, host)).toBeUndefined();
});
