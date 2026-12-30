import { expect, test } from 'bun:test';
import { holdForDrawing, pageDrawn } from '../src/launch-signal';
import { advanceLaunch, launchReady, fontLoadRevision, searchlightGeometry } from '../../../apps/vela/src/launch-state';

test('the launch cover leaves the moment the app is ready and never comes back', () => {
  expect(advanceLaunch('waiting', 'finish')).toBe('waiting');
  const fading = advanceLaunch('waiting', 'ready');
  expect(fading).toBe('exit');
  expect(advanceLaunch(fading, 'ready')).toBe(fading);
  const finished = advanceLaunch(fading, 'finish');
  expect(finished).toBe('done');
  expect(advanceLaunch(finished, 'ready')).toBe(finished);
  expect(advanceLaunch(finished, 'finish')).toBe(finished);
});

test('the launch cover waits while any page is still to be drawn', () => {
  expect(pageDrawn()).toBe(true);
  const home = holdForDrawing(), guide = holdForDrawing();
  expect(pageDrawn()).toBe(false);
  home();
  home();
  expect(pageDrawn()).toBe(false);
  guide();
  expect(pageDrawn()).toBe(true);
});

test('launch waits for the first rendered answer, including failures and signed-out routing', () => {
  expect(launchReady('offline', 'idle', true, true, false)).toBe(true);
  expect(launchReady('offline', 'idle', true, false, false)).toBe(false);
  expect(launchReady('starting', 'idle', true, false, false)).toBe(false);
  expect(launchReady('signed-in', 'loading', true, false, false)).toBe(false);
  expect(launchReady('signed-in', 'loading', true, false, false, true)).toBe(true);
  expect(launchReady('signed-in', 'ready', false, false, false)).toBe(false);
  expect(launchReady('signed-in', 'ready', true, false, false)).toBe(true);
  expect(launchReady('signed-in', 'failed', true, false, false)).toBe(true);
  expect(launchReady('signed-out', 'idle', true, false, false)).toBe(false);
  expect(launchReady('signed-out', 'idle', true, true, false)).toBe(true);
  expect(launchReady('starting', 'idle', true, false, true)).toBe(true);
});
test('a signed-in search can draw while the unrelated home feed is pending', () => {
  expect(launchReady('signed-in', 'loading', true, false, false, false, true)).toBe(true);
  expect(launchReady('starting', 'loading', true, false, false, false, true)).toBe(false);
  expect(launchReady('signed-in', 'loading', false, false, false, false, true)).toBe(false);
});
test('mounted watch chrome releases launch while Home and playback are pending', () => {
  expect(launchReady('signed-in', 'loading', true, false, false, false, false, true)).toBe(true);
  expect(launchReady('starting', 'loading', true, false, false, false, false, true)).toBe(false);
  expect(launchReady('signed-in', 'loading', false, false, false, false, false, true)).toBe(false);
});
test('searchlight viewport and wordmark keep the approved phone and TV proportions', () => {
  const phone = searchlightGeometry(390, 844);
  expect(phone.markWidth).toBeCloseTo(163.8);
  expect(phone.markHeight).toBeCloseTo(103.74);
  expect(phone.wordWidth).toBeCloseTo(63.96);
  expect(searchlightGeometry(1920, 1080)).toEqual(searchlightGeometry(3840, 2160));
  expect(searchlightGeometry(1920, 1080).markWidth).toBe(300);
});

test('the first font load gates launch and later loads preserve route readiness', () => {
  const launchWithFonts = (revision: number) => launchReady('signed-out', 'idle', revision > 0, true, false);
  const initial = fontLoadRevision(0, 'loading');
  expect(launchWithFonts(initial)).toBe(false);
  const first = fontLoadRevision(initial, 'settled');
  expect(launchWithFonts(first)).toBe(true);
  const reloading = fontLoadRevision(first, 'loading');
  expect(reloading).toBe(first);
  expect(launchWithFonts(reloading)).toBe(true);
  expect(fontLoadRevision(reloading, 'settled')).toBe(first + 1);
});
