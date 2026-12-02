// A finger or a pen on the picture: the page leaves its press to the picture's own tap, which shows
// a hidden chrome or hides a standing one at once; a second tap on the same half steps ten seconds
// and leaves the chrome as it stood, and further taps add to the run.
import { expect, test } from 'bun:test';
import { LIVE_SLACK_SECONDS } from '@vela/core';
import {
  DOUBLE_TAP_MS, engineWindow, NO_TAP, pictureGesture, pictureTap, pictureTouch, TAP_RUN_MS, tapReach, tapSide,
  type PagePointer, type PictureTap, type StepPlace, type TapMemory,
} from '../src/widgets/player/picture-tap';
import { PICTURE_TEST_ID } from '../src/widgets/player/remote-actions';

const element = (testID: string | null) => ({ getAttribute: (name: string) => (name === 'data-testid' ? testID : null) });
const picture = element(PICTURE_TEST_ID);
const pointer = (over: Partial<PagePointer> = {}): PagePointer =>
  ({ type: 'pointerdown', pointerType: 'touch', buttons: 1, target: picture, ...over });

test('a finger or a pen pressed on the picture is the picture’s own tap', () => {
  expect(pictureTouch(pointer())).toBe(true);
  expect(pictureTouch(pointer({ pointerType: 'pen' }))).toBe(true);
  // The finger moving a little before it lifts is still that tap.
  expect(pictureTouch(pointer({ type: 'pointermove' }))).toBe(true);
});

test('a mouse on the picture wakes the chrome as before', () => {
  expect(pictureTouch(pointer({ pointerType: 'mouse' }))).toBe(false);
  expect(pictureTouch(pointer({ pointerType: 'mouse', type: 'pointermove', buttons: 0 }))).toBe(false);
  expect(pictureTouch(pointer({ pointerType: undefined }))).toBe(false);
});

test('a pen that only hovers over the picture wakes the chrome', () => {
  expect(pictureTouch(pointer({ pointerType: 'pen', type: 'pointermove', buttons: 0 }))).toBe(false);
});

test('a finger on a control, or anywhere else on the page, wakes the chrome as before', () => {
  expect(pictureTouch(pointer({ target: element('player-scrub') }))).toBe(false);
  expect(pictureTouch(pointer({ target: element(null) }))).toBe(false);
  expect(pictureTouch(pointer({ target: null }))).toBe(false);
  expect(pictureTouch(pointer({ target: {} }))).toBe(false);
});

const at = (now: number, over: Partial<PictureTap> = {}): PictureTap =>
  ({ now, side: 'forward', chromeUp: false, reach: 10, interruptedAt: Number.NEGATIVE_INFINITY, scrubbing: false, ...over });

/** What a run of taps does, tap by tap: a single tap, or a step with the run's total and what it does to the chrome. */
function taps(...run: PictureTap[]) {
  let memory: TapMemory = NO_TAP;
  return run.map(tap => {
    const outcome = pictureTap(memory, tap);
    memory = outcome.memory;
    if (outcome.kind === 'single') return 'single';
    return [outcome.kind, tap.side, outcome.memory.seconds, ...(outcome.chrome ? [outcome.chrome] : [])].join(' ');
  });
}

test('one tap is a single tap at once, at any clock reading', () => {
  expect(taps(at(1000))).toEqual(['single']);
  expect(taps(at(0))).toEqual(['single']);
  expect(taps(at(1000, { side: 'back', chromeUp: true }))).toEqual(['single']);
});

test('a double tap on the right half steps forward and hides the chrome its first tap showed', () => {
  // The second tap reads the chrome as its first tap left it; the run remembers how it stood before.
  expect(taps(at(1000), at(1200, { chromeUp: true }))).toEqual(['single', 'step forward 10 hide']);
});

test('a double tap on the left half steps back', () => {
  expect(taps(at(1000, { side: 'back' }), at(1200, { side: 'back', chromeUp: true }))).toEqual(['single', 'step back 10 hide']);
});

test('a double tap over a standing chrome brings back the chrome its first tap hid', () => {
  expect(taps(at(1000, { chromeUp: true }), at(1200))).toEqual(['single', 'step forward 10 show']);
  // A redraw behind: the second tap still reads the chrome as up. The run goes by what it recorded.
  expect(taps(at(1000, { chromeUp: true }), at(1200, { chromeUp: true }))).toEqual(['single', 'step forward 10 show']);
});

test('each further tap adds a step to the same run and leaves the chrome alone', () => {
  expect(taps(at(1000), at(1200), at(1400), at(1600))).toEqual(['single', 'step forward 10 hide', 'step forward 20', 'step forward 30']);
});

test('a run takes further taps for longer than the double-tap window, counted from its last tap', () => {
  expect(taps(at(1000), at(1200), at(1200 + TAP_RUN_MS - 1), at(1200 + 2 * TAP_RUN_MS - 2)))
    .toEqual(['single', 'step forward 10 hide', 'step forward 20', 'step forward 30']);
  expect(taps(at(1000), at(1200), at(1200 + TAP_RUN_MS))).toEqual(['single', 'step forward 10 hide', 'single']);
});

test('taps further apart than the double-tap window are two single taps', () => {
  expect(taps(at(1000), at(1000 + DOUBLE_TAP_MS))).toEqual(['single', 'single']);
  expect(taps(at(1000), at(1000 + DOUBLE_TAP_MS - 1))).toEqual(['single', 'step forward 10 hide']);
});

test('quick taps on opposite halves are single taps, and the other half starts its own run', () => {
  expect(taps(at(1000), at(1150, { side: 'back' }))).toEqual(['single', 'single']);
  expect(taps(at(1000), at(1200), at(1400, { side: 'back' }), at(1600, { side: 'back', chromeUp: true })))
    .toEqual(['single', 'step forward 10 hide', 'single', 'step back 10 hide']);
});

test('where the picture cannot be stepped, two taps stay two single taps', () => {
  // A channel at the live edge, no plan yet, the end, or already at the start.
  expect(taps(at(1000, { reach: 0 }), at(1200, { reach: 0 }))).toEqual(['single', 'single']);
  expect(taps(at(1000, { reach: 0 }), at(1200, { reach: 0 }), at(1400, { reach: 0 }))).toEqual(['single', 'single', 'single']);
});

test('a step near the start or the end counts only as far as it went, and taps past it change nothing', () => {
  const back = (now: number, reach: number) => at(now, { side: 'back', reach });
  expect(taps(back(1000, 10), back(1200, 10), back(1400, 4.5), back(1600, 0), back(1800, 0)))
    .toEqual(['single', 'step back 10 hide', 'step back 14.5', 'spent back 14.5', 'spent back 14.5']);
  // The spent taps keep the run, so its badge stays and a tap after the run is a single tap again.
  expect(taps(back(1000, 10), back(1200, 10), back(1400, 0), back(1400 + TAP_RUN_MS, 0)))
    .toEqual(['single', 'step back 10 hide', 'spent back 10', 'single']);
});

test('a press with no place, a mouse and a key are not taps on a half', () => {
  expect(tapSide({ pageX: 100 }, 800)).toBe('back');
  expect(tapSide({ pageX: 399 }, 800)).toBe('back');
  expect(tapSide({ pageX: 400 }, 800)).toBe('forward');
  expect(tapSide({ pageX: 700, pointerType: 'touch' }, 800)).toBe('forward');
  expect(tapSide({ pageX: 100, pointerType: 'pen' }, 800)).toBe('back');
  expect(tapSide({ pageX: 100, pointerType: 'mouse' }, 800)).toBeNull();
  // A key press on the web clicks with an empty pointer type; a remote's select names no place.
  expect(tapSide({ pageX: 0, pointerType: '' }, 800)).toBeNull();
  expect(tapSide({}, 800)).toBeNull();
  expect(tapSide({ pageX: 100 }, 0)).toBeNull();
});

test('presses without a half never make a double tap', () => {
  expect(taps(at(1000, { side: null }), at(1100, { side: null }), at(1200, { side: null }))).toEqual(['single', 'single', 'single']);
  expect(taps(at(1000), at(1100, { side: null }), at(1200))).toEqual(['single', 'single', 'single']);
});

test('a new title or session ends the run, so one tap there is a single tap', () => {
  // Next episode keeps the player's chrome: the change counts as an interruption between the taps.
  expect(taps(at(1000), at(1200), at(1400, { interruptedAt: 1300 }))).toEqual(['single', 'step forward 10 hide', 'single']);
  expect(taps(at(1000), at(1200, { interruptedAt: 1100 }))).toEqual(['single', 'single']);
});

test('a control, a menu or a scrub between picture taps ends the run', () => {
  expect(taps(at(1000), at(1200), at(1300, { interruptedAt: 1250 }), at(1400)))
    .toEqual(['single', 'step forward 10 hide', 'single', 'step forward 10 hide']);
  // At the very moment of the last tap still counts as between.
  expect(taps(at(1000), at(1200, { interruptedAt: 1000 }))).toEqual(['single', 'single']);
});

test('no tap is recognised while a scrub is in progress, and none pairs with one made during it', () => {
  expect(taps(at(1000), at(1200, { scrubbing: true }))).toEqual(['single', 'single']);
  expect(taps(at(1000, { scrubbing: true }), at(1200))).toEqual(['single', 'single']);
  expect(taps(at(1000), at(1200), at(1400, { scrubbing: true }), at(1600)))
    .toEqual(['single', 'step forward 10 hide', 'single', 'single']);
});

const film = (over: Partial<StepPlace> = {}): StepPlace =>
  ({ blocked: false, live: false, archive: false, window: null, duration: 3600, from: 100, to: 110, toLive: false, engineWindow: false, ...over } as StepPlace);
/** Start over at 20:00 into a programme on air: the window runs from its start to the live edge. */
const startOver = (from: number, over: Partial<StepPlace> = {}): StepPlace => {
  const window = { start: 0, edge: 1200, delayed: true, startOver: true };
  const to = Math.min(window.edge, from + 10);
  return film({ live: true, archive: true, window, from, to, toLive: to >= window.edge - LIVE_SLACK_SECONDS, engineWindow: true, ...over });
};

test('a step’s reach is the distance the picture will actually move', () => {
  expect(tapReach(10, film())).toBe(10);
  expect(tapReach(10, film({ from: 3595, to: 3600 }))).toBe(5);
  expect(tapReach(10, film({ from: 3599.5, to: 3600 }))).toBe(0);
  expect(tapReach(-10, film({ from: 4, to: 0 }))).toBe(4);
  expect(tapReach(10, film({ blocked: true }))).toBe(0);
});

test('Start over counts a step only as far as the seek goes, short of the live edge by the stream’s latency', () => {
  const latest = 1200 - LIVE_SLACK_SECONDS;
  expect(tapReach(10, startOver(latest - 30))).toBe(10);
  expect(tapReach(10, startOver(latest - 4))).toBe(4);
  // At the latest place a seek may land, further taps toward the edge move nothing.
  expect(tapReach(10, startOver(latest))).toBe(0);
  expect(tapReach(10, startOver(latest - 0.5))).toBe(0);
  // Nearer the edge than that, a step forward would land further back: it is no step forward.
  expect(tapReach(10, startOver(1195))).toBe(0);
  // Back from the latest place still steps.
  expect(tapReach(-10, startOver(latest, { to: latest - 10, toLive: false }))).toBe(10);
});

test('a live stream takes tap steps only once the engine has reported its window', () => {
  expect(tapReach(-10, startOver(600, { to: 590, toLive: false, engineWindow: false }))).toBe(0);
  expect(tapReach(-10, startOver(600, { to: 590, toLive: false }))).toBe(10);
  const channel = { start: 0, edge: 1800, delayed: true, startOver: false };
  expect(tapReach(-10, film({ live: true, window: channel, from: 900, to: 890, engineWindow: false }))).toBe(0);
  expect(tapReach(-10, film({ live: true, window: channel, from: 900, to: 890, engineWindow: true }))).toBe(10);
  // A channel stepped back to live moves to the edge, as the step buttons do.
  expect(tapReach(10, film({ live: true, window: channel, from: 1780, to: 1790, toLive: true, engineWindow: true }))).toBe(10);
  expect(tapReach(-10, film({ live: true, window: null, engineWindow: true }))).toBe(0);
});

test('on the web a click that names no pointer is a tap only after a finger or a pen pressed the picture', () => {
  // Older browsers and synthetic activations click without a pointer type.
  expect(tapSide({ pageX: 100, isTrusted: true }, 800, { touched: false })).toBeNull();
  expect(tapSide({ pageX: 100, isTrusted: true }, 800, { touched: true })).toBe('back');
  // A script's click is no finger's, whatever pressed the picture before it.
  expect(tapSide({ pageX: 100, isTrusted: false }, 800, { touched: true })).toBeNull();
  expect(tapSide({ pageX: 100 }, 800, { touched: true })).toBeNull();
  expect(tapSide({ pageX: 700, pointerType: 'touch' }, 800, { touched: false })).toBe('forward');
  expect(tapSide({ pageX: 100, pointerType: 'mouse' }, 800, { touched: true })).toBeNull();
  expect(tapSide({ pageX: 100, pointerType: '' }, 800, { touched: true })).toBeNull();
  // Native presses name no pointer and are unchanged.
  expect(tapSide({ pageX: 100 }, 800)).toBe('back');
});

test('a finger or a pen on the picture marks the gesture until it is cancelled', () => {
  expect(pictureGesture(false, { type: 'pointerdown', pointerType: 'touch' })).toBe(true);
  expect(pictureGesture(false, { type: 'pointerdown', pointerType: 'pen' })).toBe(true);
  expect(pictureGesture(true, { type: 'pointerdown', pointerType: 'mouse' })).toBe(false);
  // A touch the browser took back (a scroll, a system gesture) leaves no tap behind it.
  expect(pictureGesture(true, { type: 'pointercancel', pointerType: 'touch' })).toBe(false);
  expect(pictureGesture(true, { type: 'pointerup', pointerType: 'touch' })).toBe(true);
});

test('only a live edge the engine measured lets taps step a live stream', () => {
  expect(engineWindow({ edgeSeconds: 120, edgeSource: 'playlist' })).toBe(true);
  expect(engineWindow({ edgeSeconds: 120, edgeSource: 'seekable' })).toBe(true);
  expect(engineWindow({ edgeSeconds: 120 })).toBe(true);
  // The web engine echoes the plan's bounds until it has its own.
  expect(engineWindow({ edgeSeconds: 120, edgeSource: 'server' })).toBe(false);
  expect(engineWindow({ edgeSeconds: null, edgeSource: null })).toBe(false);
  expect(engineWindow(null)).toBe(false);
  expect(engineWindow(undefined)).toBe(false);
});
