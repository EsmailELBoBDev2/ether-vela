import { expect, test } from 'bun:test';
import type { Focusable } from '../src/escape';
import { firstFocus } from '../src/first-focus';

function setup() {
  const moves: Focusable[] = [];
  const pending = new Set<() => void>();
  let viewerMoved = false;
  const focus = firstFocus({
    move: target => { moves.push(target); },
    viewerMovedSince: () => viewerMoved,
    pressedSince: () => viewerMoved,
    activeElement: () => undefined,
    whenLaidOut: (_target, _primary, ready) => ready(),
    schedule: (_ms, callback) => {
      pending.add(callback);
      return () => { pending.delete(callback); };
    },
  });
  const runTimers = () => {
    for (const callback of [...pending]) {
      if (pending.delete(callback)) callback();
    }
  };
  return { focus, moves, runTimers, viewerMoves: () => { viewerMoved = true; } };
}

test('first layout focuses the primary action once and its focus event settles the route', () => {
  const { focus, moves, runTimers } = setup();
  const primary = {};
  focus.primaryLaidOut(primary);
  focus.primaryLaidOut(primary);
  expect(moves).toHaveLength(1);
  expect(moves[0]).toBe(primary);

  focus.focused(primary);
  focus.offer({}, 'play', true);
  runTimers();
  expect(moves).toEqual([primary]);
});

test('another control taking focus on its own leaves the opening retry active', () => {
  const { focus, moves, runTimers } = setup();
  const primary = {};
  focus.primaryLaidOut(primary);
  focus.focused({});
  runTimers();
  expect(moves).toEqual([primary, primary]);
});

test('a viewer move before primary layout leaves focus with the viewer', () => {
  const { focus, moves, runTimers, viewerMoves } = setup();
  viewerMoves();
  focus.primaryLaidOut({});
  runTimers();
  expect(moves).toEqual([]);
});
