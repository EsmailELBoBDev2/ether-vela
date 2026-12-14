import { expect, test } from 'bun:test';
import { seekBurst } from '../src/widgets/player/seek-burst';

test('a burst dispatches only its latest target and accepts another burst', async () => {
  const seeks = seekBurst<number>(0);
  const targets: number[] = [];
  const send = (seconds: number) => targets.push(seconds);
  seeks.submit(30, send);
  seeks.submit(50, send);
  seeks.submit(40, send);
  expect(targets).toEqual([]);
  await Bun.sleep(10);
  expect(targets).toEqual([40]);
  seeks.submit(80, send);
  await Bun.sleep(10);
  expect(targets).toEqual([40, 80]);
});

test('cancel drops a pending target without blocking a new session', async () => {
  const seeks = seekBurst<number>(0);
  const targets: number[] = [];
  const send = (seconds: number) => targets.push(seconds);
  seeks.submit(30, send);
  seeks.cancel();
  await Bun.sleep(10);
  expect(targets).toEqual([]);
  seeks.submit(90, send);
  await Bun.sleep(10);
  expect(targets).toEqual([90]);
});
