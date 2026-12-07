import { expect, test } from 'bun:test';
import { popoverBackground } from '../src/backdrop-blur';

test('a blur-capable host keeps the skin’s translucent tint', () => {
  expect(popoverBackground('#111419f5', true)).toBe('#111419f5');
});

test('a host without blur paints popover colours at full opacity', () => {
  expect(popoverBackground('#111419f5', false)).toBe('#111419');
  expect(popoverBackground('rgba(18, 36, 168, 0.96)', false)).toBe('#1224a8');
});

test('the fallback preserves transparent wrappers and solid panels', () => {
  expect(popoverBackground('#1230', false)).toBe('#1230');
  expect(popoverBackground('transparent', false)).toBe('transparent');
  expect(popoverBackground('#123456', false)).toBe('#123456');
});
