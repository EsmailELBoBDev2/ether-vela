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

test('the featured title acknowledging opening focus cancels its delayed retry', () => {
  const { focus, moves, runTimers } = setup();
  const featured = {};
  focus.offer(featured, 'select');
  runTimers();
  focus.focused(featured);
  runTimers();
  expect(moves).toEqual([featured]);
});

test('an acknowledged fallback still allows a late primary action to take initial focus', () => {
  const { focus, moves, runTimers } = setup();
  const fallback = {};
  const primary = {};
  focus.offer(fallback, 'select');
  runTimers();
  focus.focused(fallback);
  focus.offer(primary, 'play');
  focus.focused(primary);
  runTimers();
  expect(moves).toEqual([fallback, primary]);
});

test('the featured target can request focus through its guide and acknowledge by control', () => {
  const { focus, moves, runTimers } = setup();
  const featured = {};
  const requests: Focusable[] = [];
  focus.offer(featured, 'select', false, () => {
    requests.push(featured);
    focus.focused(featured);
  });
  runTimers();
  runTimers();
  expect(requests).toEqual([featured]);
  expect(moves).toEqual([]);
});
