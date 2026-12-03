import { expect, test } from 'bun:test';
import { visibilityChanges } from '../src/widgets/common/visibility-changes';

test('a new continuation can enter range while the sentinel remains visible', () => {
  const requests: string[] = [];
  const observe = (cursor: string) => visibilityChanges(visible => {
    if (visible && cursor) requests.push(cursor);
  });

  const first = observe('first');
  first.measure(true);
  first.measure(true);
  expect(requests).toEqual(['first']);

  first.stop();
  const second = observe('second');
  first.measure(true); // A measurement from the previous page arrived late.
  second.measure(true);
  second.measure(true);
  expect(requests).toEqual(['first', 'second']);

  second.stop();
  const third = observe('third');
  third.measure(false); // The appended content moved the sentinel out of range.
  expect(requests).toEqual(['first', 'second']);
  third.stop();
  observe('').measure(true);
  expect(requests).toEqual(['first', 'second']);
});
