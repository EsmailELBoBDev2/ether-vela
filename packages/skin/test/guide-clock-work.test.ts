import { expect, test } from 'bun:test';
import { guideClockWork } from '../src/widgets/guide/clock-work';

function clock() {
  let now = 0;
  let nextId = 0;
  const timers = new Map<number, { at: number; run(): void }>();
  let idle: (() => void) | undefined;
  const projects: number[] = [];
  const work = guideClockWork({
    now: () => now,
    set(run, delay) {
      const id = ++nextId;
      timers.set(id, { at: now + delay, run });
      return id as unknown as ReturnType<typeof setTimeout>;
    },
    clear(timer) { if (timer !== undefined) timers.delete(Number(timer)); },
    idle(run) {
      idle = run;
      return () => { idle = undefined; };
    },
  }, () => projects.push(now));
  return {
    work, projects,
    advance(at: number) {
      now = at;
      for (const [id, timer] of timers) {
        if (timer.at > now) continue;
        timers.delete(id);
        timer.run();
      }
    },
    idle() { idle?.(); },
  };
}

test('a minute tick during paced remote input waits for one idle callback after the train', () => {
  const { work, projects, advance, idle } = clock();
  work.input();
  work.request();
  advance(1100);
  work.input();
  work.request();
  advance(2499);
  idle();
  expect(projects).toEqual([]);
  advance(2500);
  expect(projects).toEqual([]);
  idle();
  expect(projects).toEqual([2500]);
});

test('new input cancels an idle projection and closing the guide discards it', () => {
  const { work, projects, advance, idle } = clock();
  work.request();
  work.input();
  idle();
  advance(1400);
  work.clear();
  idle();
  expect(projects).toEqual([]);
});
