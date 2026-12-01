import { expect, test } from 'bun:test';
import { exitBack } from '../src/exit-back';

const home = { leavesApp: true, enabled: true, canGoBack: false, overlayOpen: false, confirming: false };

test('Back at the root asks before leaving and Back again dismisses', () => {
  expect(exitBack(home)).toBe('confirm');
  expect(exitBack({ ...home, confirming: true })).toBe('dismiss');
});

test('Back falls through on other hosts or when the viewer opts out', () => {
  expect(exitBack({ ...home, leavesApp: false })).toBe('pass');
  expect(exitBack({ ...home, enabled: false })).toBe('pass');
});

test('navigation history and open overlays take priority', () => {
  expect(exitBack({ ...home, canGoBack: true })).toBe('pass');
  expect(exitBack({ ...home, overlayOpen: true })).toBe('pass');
});
