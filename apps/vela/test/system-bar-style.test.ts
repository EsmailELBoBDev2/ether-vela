import { expect, test } from 'bun:test';
import { pageAppearance } from '../src/system-bar-style';

test('cream pages use light native chrome and dark pages use dark native chrome', () => {
  expect(pageAppearance(0xfffaf4e7 | 0)).toBe('light');
  expect(pageAppearance(0xff101216 | 0)).toBe('dark');
  expect(pageAppearance(undefined)).toBe('dark');
});
