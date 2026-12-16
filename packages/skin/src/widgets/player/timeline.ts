import type { TimelinePress } from './remote-actions';

type Direction = -1 | 1;
type Step = (direction: Direction, heldMs?: number) => void;
type Hold = {
  direction: Direction;
  start: number;
  timer?: ReturnType<typeof setInterval>;
  stale?: ReturnType<typeof setTimeout>;
};
type Preview = {
  position: number;
  windowStart: number;
  direction: Direction;
  kind: 'tap' | 'running' | 'quiet' | 'released';
  commit(offset: number): void;
};

const SETTLE_MS = 650;
const STALE_REPEAT_MS = 500;

/** One timeline per playback source. Controls can disappear while the watch
 * stays open. Every way out takes the same last step before calling the player. */
export function playbackTimeline(current = () => true, flush = () => {}) {
  let preview: Preview | undefined;
  let settle: ReturnType<typeof setTimeout> | undefined;
  let hold: Hold | undefined;
  let step: Step | undefined;
  const pendingPress = { current: null as TimelinePress | null };

  function stopRepeat(direction?: Direction) {
    if (pendingPress.current && (!direction || pendingPress.current.direction === direction)) {
      pendingPress.current.state = 'interrupted';
      pendingPress.current = null;
    }
    if (!hold || (direction && hold.direction !== direction)) return;
    clearInterval(hold.timer);
    clearTimeout(hold.stale);
    hold = undefined;
    if (preview) preview.kind = 'released';
  }

  function take() {
    const target = preview;
    preview = undefined;
    clearTimeout(settle);
    settle = undefined;
    return target;
  }

  function consume(deadline = false) {
    const target = take();
    // A quiet press can still resume on its original ramp after settlement.
    if (!deadline || target?.kind !== 'quiet') stopRepeat();
    if (!target || !current()) return;
    target.commit(target.position - target.windowStart);
    if (!deadline) flush();
  }

  function run(active: Hold) {
    const tick = () => step?.(active.direction, performance.now() - active.start);
    active.timer = setInterval(tick, 150);
    tick();
  }

  return {
    pendingPress,
    attach(report: Step) {
      step = report;
      return () => {
        if (step !== report) return;
        step = undefined;
        consume();
      };
    },
    offset() {
      return preview && preview.position - preview.windowStart;
    },
    preview(direction: Direction, seconds: number, windowStart: number, commit: Preview['commit']) {
      if (hold && hold.direction !== direction) stopRepeat();
      take();
      preview = { direction, position: windowStart + seconds, windowStart, commit, kind: hold ? 'running' : 'tap' };
      settle = setTimeout(() => consume(true), SETTLE_MS);
    },
    startRepeat(direction: Direction) {
      if (hold?.direction === direction) return;
      stopRepeat();
      hold = { direction, start: performance.now() };
      run(hold);
    },
    refreshRepeat(direction: Direction) {
      const active = hold;
      if (active?.direction !== direction) return;
      if (active.timer === undefined) run(active);
      clearTimeout(active.stale);
      active.stale = setTimeout(() => {
        clearInterval(active.timer);
        active.timer = undefined;
        if (preview) preview.kind = 'quiet';
      }, STALE_REPEAT_MS);
    },
    stopRepeat,
    cancelPress(direction: Direction) {
      if (preview?.direction === direction) consume();
      else stopRepeat(direction);
    },
    finishHold() { consume(); },
    onBackground() {
      if (pendingPress.current) step?.(pendingPress.current.direction);
      consume();
    },
    discard() {
      take();
      stopRepeat();
    },
  };
}

export type PlaybackTimeline = ReturnType<typeof playbackTimeline>;
