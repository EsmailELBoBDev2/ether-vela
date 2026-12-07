import { expect, test } from 'bun:test';
import { measureScrubTrack, scrubResponder, scrubFraction, scrubResult, type ScrubGesture } from '../src/widgets/player/scrub-gesture';

test('the scrubber paints a clamped position and waits for a known duration', () => {
  expect(scrubFraction(40, 80)).toBe(0.5);
  expect(scrubFraction(-10, 80)).toBe(0);
  expect(scrubFraction(100, 80)).toBe(1);
  expect(scrubFraction(40, 0)).toBe(0);
});

const bounds = { x: 20, width: 200 };

test('release before measurement clears the preview and keeps the release point for the seek', () => {
  const press: ScrubGesture = { pageX: 60, released: false };
  expect(scrubResult(press, 100)).toEqual({ preview: null, seek: null });
  const release = { ...press, pageX: 140, released: true };
  expect(scrubResult(release, 100)).toEqual({ preview: null, seek: null });
  expect(scrubResult({ ...release, bounds }, 100)).toEqual({ preview: null, seek: 60 });
});

test('a measured drag previews its latest position until release', () => {
  const press: ScrubGesture = { pageX: 60, released: false, bounds };
  expect(scrubResult(press, 100)).toEqual({ preview: 20, seek: null });
  const move = { ...press, pageX: 120 };
  expect(scrubResult(move, 100)).toEqual({ preview: 50, seek: null });
  expect(scrubResult({ ...move, pageX: 250, released: true }, 100)).toEqual({ preview: null, seek: 100 });
});

test('missing, collapsed and non-finite measurements never turn a click into an end seek', () => {
  for (const bounds of [undefined, { x: 0, width: 0 }, { x: 0, width: NaN }, { x: Infinity, width: 200 }]) {
    expect(scrubResult({ pageX: 80, released: true, bounds }, 100)).toEqual({ preview: null, seek: null });
  }
});

test('DOM bounds and pointer pageX agree within a horizontally scrolled viewport', () => {
  const track = {
    getBoundingClientRect: () => ({ left: 80.5, width: 600 }),
    ownerDocument: { defaultView: { scrollX: 180 } },
    measureInWindow() { throw new Error('The DOM track is available synchronously'); },
  };
  const seeks: (number | null)[] = [];
  measureScrubTrack(track, bounds => {
    seeks.push(scrubResult({ pageX: 320.5, released: true, bounds }, 1000).seek);
  });
  expect(seeks).toEqual([100]);
});

test('native measurement keeps the latest release coordinate while layout is pending', () => {
  let finishMeasurement: ((x: number, y: number, width: number) => void) | undefined;
  const track = {
    measureInWindow(callback: (x: number, y: number, width: number) => void) { finishMeasurement = callback; },
  };
  const press: ScrubGesture = { pageX: 30, released: false };
  measureScrubTrack(track, bounds => { press.bounds = bounds; });
  press.pageX = 65;
  press.released = true;
  expect(scrubResult(press, 100)).toEqual({ preview: null, seek: null });
  finishMeasurement!(15, 0, 200);
  expect(scrubResult(press, 100)).toEqual({ preview: null, seek: 25 });
});

test('live scrub starts on movement, previews every move and throttles seeks to 250 ms', () => {
  const press: ScrubGesture = { pageX: 20, released: false, bounds: { x: 0, width: 100 } };
  expect(scrubResult(press, 100, 0)).toEqual({ preview: 20, seek: null });
  const drag = { ...press, moved: true, pageX: 40 };
  expect(scrubResult(drag, 100, 10)).toEqual({ preview: 40, seek: 40 });
  const next = { ...drag, pageX: 60, lastSeek: { seconds: 40, at: 10 } };
  expect(scrubResult(next, 100, 259)).toEqual({ preview: 60, seek: null });
  expect(scrubResult(next, 100, 260)).toEqual({ preview: 60, seek: 60 });
  expect(scrubResult({ ...next, pageX: 40 }, 100, 260)).toEqual({ preview: 40, seek: null });
  expect(scrubResult(next, 100)).toEqual({ preview: 60, seek: null });
});

test('release skips an already-sent target and immediately sends a different one', () => {
  const release: ScrubGesture = {
    pageX: 35, released: true, moved: true, bounds: { x: 0, width: 100 }, lastSeek: { seconds: 35, at: 200 },
  };
  expect(scrubResult(release, 100, 201)).toEqual({ preview: null, seek: null });
  expect(scrubResult({ ...release, pageX: 75 }, 100, 201)).toEqual({ preview: null, seek: 75 });
});

test('a quick tap commits once after native measurement and leaves no preview', () => {
  const updates: ReturnType<typeof scrubResult>[] = [];
  const slider = scrubResponder(press => { if (press) updates.push(scrubResult(press, 1)); });
  let measured!: (x: number, y: number, width: number) => void;
  slider.begin({ measureInWindow: callback => { measured = callback; } }, 60);
  slider.release(80);
  measured(40, 0, 160);
  expect(updates).toEqual([{ preview: null, seek: null }, { preview: null, seek: 0.25 }]);
});

test('cancelling or superseding a press discards its pending measurement', () => {
  const updates: number[] = [];
  const slider = scrubResponder(press => { if (press) updates.push(press.pageX); });
  const callbacks: ((x: number, y: number, width: number) => void)[] = [];
  const track = { measureInWindow: (callback: (x: number, y: number, width: number) => void) => { callbacks.push(callback); } };
  slider.begin(track, 10);
  slider.begin(track, 20);
  callbacks[0]!(0, 0, 100);
  slider.cancel();
  callbacks[1]!(0, 0, 100);
  expect(updates).toEqual([]);
});
