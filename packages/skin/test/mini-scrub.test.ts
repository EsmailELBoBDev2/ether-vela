import { expect, test } from 'bun:test';
import { measureScrubTrack, scrubResult, type ScrubGesture } from '../src/widgets/player/scrub-gesture';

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
