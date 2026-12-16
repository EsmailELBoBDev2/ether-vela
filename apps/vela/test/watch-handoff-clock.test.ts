import { expect, test } from 'bun:test';
import { watchHandoffWaitMs } from '../src/watch-handoff-clock';

test('a ready replacement waits until the outgoing player reaches its first frame', () => {
  const playing = { position: 405, speed: 1.5, state: 'playing' };
  expect(watchHandoffWaitMs(playing, 409, 500)).toBeCloseTo(2066.67, 2);
  expect(watchHandoffWaitMs(playing, 409, 9000)).toBeCloseTo(1566.67, 2);
  expect(watchHandoffWaitMs({ ...playing, position: 410 }, 409, 0)).toBe(0);
  expect(watchHandoffWaitMs({ ...playing, state: 'buffering' }, 409, 1000)).toBe(0);
});
