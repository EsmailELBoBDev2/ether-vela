import { expect, test } from 'bun:test';
import { recapPeriod } from '../src/features/recap-period';

test('the registered recap uses its route period ahead of legacy state and its document default', () => {
  const fallback = () => 'year';
  expect(recapPeriod('week', 'all', fallback)).toBe('week');
  expect(recapPeriod('', 'all', fallback)).toBe('all');
  expect(recapPeriod(undefined, '', fallback)).toBe('year');
  expect(recapPeriod('unknown', 'all', fallback)).toBe('month');
});
