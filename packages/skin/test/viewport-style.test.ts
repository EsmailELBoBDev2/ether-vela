import { expect, mock, test } from 'bun:test';
import type { Viewport } from '../src/css';
import { memoizeViewportStyle } from '../src/viewport-style';
mock.module('react-native', () => ({ Platform: { OS: 'ios', isTV: false } }));
const { length } = await import('../src/css');
const { inheritText } = await import('../src/text-inheritance');

const viewport = (width: number, height = 700, top = 0): Viewport => ({
  width, height, insets: { top, right: 0, bottom: 0, left: 0 }, pxScale: 1,
});

test('a fixed card keeps its translated geometry across viewport changes', () => {
  let calls = 0;
  const translate = memoizeViewportStyle(v => {
    calls++;
    return { width: length('126px', { viewport: v, axis: 'x', fontSize: 16 }) };
  });
  const first = translate(viewport(360));
  expect(translate(viewport(750, 336, 40))).toBe(first);
  expect(calls).toBe(1);
});

test('real geometry changes redraw, while a clamped value retains identity', () => {
  const translate = memoizeViewportStyle(v => ({
    width: length('clamp(80px, 20vw, 100px)', { viewport: v, axis: 'x', fontSize: 16 }),
    paddingTop: length('env(safe-area-inset-top)', { viewport: v, axis: 'y', fontSize: 16 }),
  }));
  const narrow = translate(viewport(360));
  const wide = translate(viewport(660));
  expect(wide).not.toBe(narrow);
  expect(translate(viewport(750))).toBe(wide);
  expect(translate(viewport(750, 700, 30)).paddingTop).toBe(30);
});

test('inherited text stays stable at equal computed font sizes', () => {
  const root = { rows: {}, fontSize: 16 };
  const small = viewport(360);
  expect(inheritText(root, { 'font-size': '18px' }, viewport(750)))
    .toBe(inheritText(root, { 'font-size': '18px' }, small));
  expect(inheritText(root, { 'font-size': '4vw' }, viewport(750)))
    .not.toBe(inheritText(root, { 'font-size': '4vw' }, small));
});
