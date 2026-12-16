import { expect, test } from 'bun:test';
import { canSkipDisabledPager, pagerBinding, pagerState, readsPager, reportPager, subscribePager } from '../src/pager-book';
import type { RNode } from '../src/resolve';

test('a hidden disabled pager can skip its view only when it is an absolute decoration', () => {
  const arrow: Extract<RNode, { kind: 'box' }> = {
    kind: 'box', base: { style: { position: 'absolute' } }, disabledStyle: { opacity: '0' },
    children: [], press: { action: 'pagePrev' }, when: [], states: [], group: false, controlStates: false, order: 0,
  };
  expect(canSkipDisabledPager(arrow)).toBe(true);
  expect(canSkipDisabledPager({ ...arrow, disabledStyle: { opacity: '0.4' } })).toBe(false);
  expect(canSkipDisabledPager({ ...arrow, base: { style: { position: 'relative' } } })).toBe(false);
  expect(canSkipDisabledPager({ ...arrow, children: [arrow] })).toBe(false);
  expect(canSkipDisabledPager({ ...arrow, states: [{ when: [], layer: { style: { position: 'relative' } } }] })).toBe(false);
  expect(canSkipDisabledPager({ ...arrow, disabledStyle: { opacity: '0', position: 'relative' } })).toBe(false);
  expect(canSkipDisabledPager({ ...arrow, base: { ...arrow.base, groupFocus: { position: 'relative' } } })).toBe(false);
});

test('a row report reaches only that row, and only when its ends change', () => {
  const calls: string[] = [];
  const stopA = subscribePager('row-a', () => calls.push('a'));
  const stopB = subscribePager('row-b', () => calls.push('b'));
  reportPager('row-a', { atStart: true, atEnd: false });
  reportPager('row-a', { atStart: true, atEnd: false });
  expect(calls).toEqual(['a']);
  expect(pagerState('row-a')).toEqual({ atStart: true, atEnd: false });
  expect(pagerState('row-b')).toBeUndefined();
  stopA();
  reportPager('row-a', { atStart: false, atEnd: false });
  expect(calls).toEqual(['a']);
  stopB();
});

test('a node reads pager state through its own tests, not through its children', () => {
  const atEnd = pagerBinding(() => 'true');
  const other = () => 'x';
  const arrow = { kind: 'box', when: [{ read: other }], disabled: [{ read: atEnd }], children: [] };
  const row = { kind: 'box', when: [{ read: other }], children: [arrow] };
  const repeat = { kind: 'repeat', item: arrow };
  expect(readsPager(arrow)).toBe(true);
  expect(readsPager(row)).toBe(false);
  expect(readsPager(repeat)).toBe(false);
  expect(readsPager({ kind: 'text', text: { parts: ['Next ', atEnd] } })).toBe(true);
});
