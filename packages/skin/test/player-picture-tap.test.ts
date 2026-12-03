// A finger or a pen on the picture: the page leaves its press to the picture's own tap, which shows
// a hidden chrome or hides a standing one at once; a second tap on the same half steps ten seconds
// and leaves the chrome as it stood, and further taps add to the run.
import { expect, test } from 'bun:test';
import { LIVE_SLACK_SECONDS } from '@vela/core';
import {
  DOUBLE_TAP_MS, engineWindow, fingerPress, NO_GESTURE, NO_TAP, pictureGesture, pictureTap, pictureTouch, TAP_RUN_MS, tapReach, tapSide,
  type PagePointer, type PictureGesture, type PicturePress, type PictureTap, type StepPlace, type TapMemory,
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

test('the left half of the picture steps back and the right half forward', () => {
  expect(tapSide({ pageX: 100 }, 800)).toBe('back');
  expect(tapSide({ pageX: 399 }, 800)).toBe('back');
  expect(tapSide({ pageX: 400 }, 800)).toBe('forward');
  expect(tapSide({ pageX: 700 }, 800)).toBe('forward');
  // A press with no place has no half.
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

// A press as the picture's Pressable reports it, and the gesture its pointer events have marked.
// The handlers name the event's kind: a native pointer payload carries no `type`.
type Feed = ['down' | 'up' | 'cancel', { pointerType?: string; isTrusted?: boolean }];
const gesture = (...events: Feed[]) => events.reduce<PictureGesture>((marked, [kind, payload]) => pictureGesture(marked, kind, payload, 0), NO_GESTURE);
const down = (pointerType: string): Feed => ['down', { pointerType }];
const cancel: Feed = ['cancel', {}];
const WEB = { pointers: true, mouse: false };
const NATIVE = { pointers: false, mouse: false };
const finger = (press: PicturePress, marked: PictureGesture = NO_GESTURE, host = WEB, now = 0) => fingerPress(marked, press, host, now);

test('on the web a click that names no pointer is a finger only after a finger or a pen pressed the picture', () => {
  // Older browsers and synthetic activations click without a pointer type.
  expect(finger({ pageX: 100, isTrusted: true }, gesture(down('mouse')))).toBe(false);
  expect(finger({ pageX: 100, isTrusted: true }, gesture(down('touch')))).toBe(true);
  expect(finger({ pageX: 100, isTrusted: true }, gesture(down('pen')))).toBe(true);
  // A script's untyped click is no finger's, whatever pressed the picture before it.
  expect(finger({ pageX: 100, isTrusted: false }, gesture(down('touch')))).toBe(false);
  // A gesture the browser took back (a scroll, a system gesture) leaves no finger behind it.
  expect(finger({ pageX: 100, isTrusted: true }, gesture(down('touch'), cancel))).toBe(false);
  // A click that names its pointer is taken at its word.
  expect(finger({ pageX: 700, pointerType: 'touch', isTrusted: true }, gesture(down('mouse')))).toBe(true);
  expect(finger({ pageX: 100, pointerType: 'mouse', isTrusted: true }, gesture(down('mouse')))).toBe(false);
  // A key press on the web clicks with an empty pointer type.
  expect(finger({ pageX: 0, pointerType: '', isTrusted: true }, gesture(down('touch')))).toBe(false);
});

test('on the web a click that names a finger or a pen is taken at its word, a script’s too', () => {
  expect(finger({ pageX: 700, pointerType: 'touch', isTrusted: false })).toBe(true);
  expect(finger({ pageX: 700, pointerType: 'pen', isTrusted: false })).toBe(true);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: false })).toBe(false);
});

test('on the web an untyped click with no press of its own is never a finger', () => {
  // A fresh picture: an accessibility click before any pointer has pressed it.
  expect(finger({ pageX: 0, isTrusted: true })).toBe(false);
  expect(finger({ pageX: 100, isTrusted: true })).toBe(false);
  expect(finger({ pageX: 100, isTrusted: true }, NO_GESTURE, { pointers: true, mouse: true })).toBe(false);
});

test('a television’s select is never a finger', () => {
  // It names no place, on a host with pointer events or without.
  expect(finger({}, NO_GESTURE, NATIVE)).toBe(false);
  expect(finger({ isTrusted: true }, gesture(down('touch')))).toBe(false);
});

test('a mouse on native Android is never a finger', () => {
  // The host reports the mouse; the press itself names no pointer.
  expect(finger({ pageX: 100 }, NO_GESTURE, { pointers: false, mouse: true })).toBe(false);
  expect(finger({ pageX: 100 }, NO_GESTURE, NATIVE)).toBe(true);
});

test('where the host delivers pointer events to a native press, they decide over its input report', () => {
  // A native press names no pointer and carries no trust flag: the gesture's own pointer wins.
  const host = { pointers: true, mouse: true };
  expect(finger({ pageX: 100 }, gesture(down('touch')), host)).toBe(true);
  expect(finger({ pageX: 100 }, gesture(down('pen')), host)).toBe(true);
  expect(finger({ pageX: 100 }, gesture(down('mouse')), { pointers: true, mouse: false })).toBe(false);
  expect(finger({ pageX: 100 }, gesture(down('touch'), cancel), host)).toBe(false);
  // With pointer events, a press no pointer marked is no finger's: the input report is not asked.
  expect(finger({ pageX: 100 }, NO_GESTURE, { pointers: true, mouse: false })).toBe(false);
});

test('a pointer that is not a finger or a pen marks the gesture as no finger’s', () => {
  expect(gesture(down('touch'))?.pointer).toBe('finger');
  expect(gesture(down('pen'))?.pointer).toBe('finger');
  expect(gesture(down('touch'), down('mouse'))?.pointer).toBe('other');
  expect(gesture(down('touch'), cancel)?.pointer).toBe('other');
  expect(gesture()).toBeNull();
  // The kind comes from the handler, so a payload with no `type` (iOS Fabric) still marks the gesture.
  expect(pictureGesture(NO_GESTURE, 'down', { pointerType: 'touch' }, 5)).toEqual({ pointer: 'finger', at: 5 });
  expect(pictureGesture(gesture(down('touch')), 'cancel', { pointerType: 'touch' }, 5)?.pointer).toBe('other');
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

// WebKit's touch emulation: a finger's pointerdown, then a compatibility click that says `mouse`.
test('a click that says mouse right after a finger pressed the picture is that finger’s tap', () => {
  const touched = gesture(down('touch'));
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, touched, WEB, 120)).toBe(true);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('pen')), WEB, 120)).toBe(true);
  // The press takes the gesture's mark, so the next click that says mouse has no finger behind it.
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, NO_GESTURE, WEB, 200)).toBe(false);
});

test('a real mouse click is a mouse click, after its own pointerdown or with none in its gesture', () => {
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('mouse')), WEB, 50)).toBe(false);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('touch'), down('mouse')), WEB, 50)).toBe(false);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, NO_GESTURE, WEB, 50)).toBe(false);
  // A gesture the browser took back leaves no finger for the click.
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('touch'), cancel), WEB, 50)).toBe(false);
});

test('a finger’s pointerdown long past, or a script’s, never turns a mouse click into a tap', () => {
  const touched = gesture(down('touch'));
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, touched, WEB, 600)).toBe(true);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, touched, WEB, 5_000)).toBe(false);
  // A script's click, or a finger's pointerdown a script sent, pairs with nothing.
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: false }, touched, WEB, 50)).toBe(false);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(['down', { pointerType: 'touch', isTrusted: false }]), WEB, 50)).toBe(false);
});

test('a mouse button let go over the picture keeps its click a mouse click, even if a finger touched down meanwhile', () => {
  const up = (pointerType: string): Feed => ['up', { pointerType }];
  const held = gesture(down('mouse'), down('touch'), up('mouse'));
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, held, WEB, 50)).toBe(false);
  // A finger lifting, or a script's mouse pointerup, leaves the finger's mark.
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('touch'), up('touch')), WEB, 50)).toBe(true);
  expect(finger({ pageX: 700, pointerType: 'mouse', isTrusted: true }, gesture(down('touch'), ['up', { pointerType: 'mouse', isTrusted: false }]), WEB, 50)).toBe(true);
});
