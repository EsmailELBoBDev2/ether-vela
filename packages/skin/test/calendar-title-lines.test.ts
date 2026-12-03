import { expect, test } from 'bun:test';
import { titleLines } from '../src/widgets/calendar/title-lines';

test('Calendar fits complete words into narrow week columns', () => {
  const { lines, fontSize } = titleLines('Meridian Station', 37, 14, 3);
  expect(lines).toEqual(['Meridian', 'Station']);
  expect(fontSize).toBeLessThan(14);
  expect(titleLines('Meridian Station', 31, 8, 2, 6).lines).toEqual(['Meridian', 'Station']);
});

test('Calendar elides titles at word boundaries and honors the line limit', () => {
  expect(titleLines('One Two Three Four Five', 35, 12, 3).lines).toEqual(['One', 'Two', 'Three…']);
  expect(titleLines('The Last Observatory', 37, 9, 3).lines).toEqual(['The', 'Last…']);
  expect(titleLines('Observatory', 9, 12, 3).lines).toEqual(['…']);
});
