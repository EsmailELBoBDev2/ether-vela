import { expect, test } from 'bun:test';
import { guideRowFocus } from '../src/widgets/guide/row-focus';

test('guide focus invalidates the old and new channel only', () => {
  const focus = guideRowFocus({ channel: 'a', programme: 'a1', minute: 50 });
  const changes: string[] = [];
  focus.subscribe('a', () => changes.push('a'));
  focus.subscribe('b', () => changes.push('b'));
  focus.subscribe('c', () => changes.push('c'));
  const close = focus.observe(() => changes.push('anchor'));
  focus.set({ channel: 'b', programme: 'b1', minute: 50 });
  expect(changes).toEqual(['a', 'b', 'anchor']);
  expect(focus.read('a')).toBeUndefined();
  expect(focus.read('b')).toEqual({ channel: 'b', programme: 'b1', minute: 50 });

  focus.set({ channel: 'b', programme: 'b1', minute: 50 });
  expect(changes).toEqual(['a', 'b', 'anchor']);
  close();
  focus.set({ channel: 'b', programme: 'b2', minute: 80 });
  expect(changes).toEqual(['a', 'b', 'anchor', 'b']);
});

test('recycling a row stops listening to its former channel', () => {
  const focus = guideRowFocus({ channel: 'a', programme: 'a1', minute: 50 });
  let recycled = 0;
  const unsubscribe = focus.subscribe('a', () => { recycled++; });
  unsubscribe();
  focus.subscribe('b', () => { recycled++; });
  focus.set({ channel: 'c', programme: 'c1', minute: 50 });
  expect(recycled).toBe(0);
  focus.set({ channel: 'b', programme: 'b1', minute: 50 });
  expect(recycled).toBe(1);
});

test('a viewport listener sees the new focus during a window move', () => {
  const focus = guideRowFocus({ channel: 'a', programme: 'a1', minute: 50 }, 5);
  const views: Array<[string, number]> = [];
  focus.watchOffset(() => views.push([focus.current().channel, focus.offset()]));
  focus.set({ channel: 'b', programme: 'b1', minute: 50 }, 5);
  focus.set({ channel: 'c', programme: 'c1', minute: 50 }, 10);
  expect(views).toEqual([['c', 10]]);
});
