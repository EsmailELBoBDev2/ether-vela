import { expect, test } from 'bun:test';
import { monthEventSplit } from '../src/widgets/calendar/month-capacity';

test('a one-slot month cell shows its first event and counts only the remaining events', () => {
  expect(monthEventSplit(2, 1)).toEqual({ shown: 1, more: 1 });
  expect(monthEventSplit(5, 2)).toEqual({ shown: 2, more: 3 });
});

test('cells with no room or with room for every event report exact counts', () => {
  expect(monthEventSplit(2, 0)).toEqual({ shown: 0, more: 2 });
  expect(monthEventSplit(2, 2)).toEqual({ shown: 2, more: 0 });
  expect(monthEventSplit(0, 3)).toEqual({ shown: 0, more: 0 });
});
