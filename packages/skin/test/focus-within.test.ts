import { expect, test } from 'bun:test';
import { focusWithinTracker } from '../src/focus-within';

test('a late blur during navigation does not collapse either ancestor', () => {
  const outer: boolean[] = [], inner: boolean[] = [];
  const nav = focusWithinTracker(value => outer.push(value));
  const section = focusWithinTracker(value => inner.push(value), nav);
  const leaveFirst = section();
  const leaveSecond = section();
  leaveFirst();
  expect(inner).toEqual([true]);
  expect(outer).toEqual([true]);
  const leaveThird = nav();
  leaveSecond();
  expect(inner).toEqual([true, false]);
  expect(outer).toEqual([true]);
  leaveThird();
  expect(outer).toEqual([true, false]);
});
