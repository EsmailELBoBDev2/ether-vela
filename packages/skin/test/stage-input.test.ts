import { expect, test } from 'bun:test';
import { grantFocus, playerHoldsPressFocus, setPlayerFocusHost, setTvHostFacts } from '../src/tv-focus';
import { PICTURE_TEST_ID, routePressFocusEvent } from '../src/widgets/player/remote-actions';
import type { Shortcuts } from '../src/widgets/player/keys';
import { hidesOnPictureOutcome, keepsStageOnReveal, stageInputFocusable, stageInputMounted, stageStillKept, timelineOnReveal } from '../src/widgets/player/stage-input';

const host = { visible: false, systemFocus: true, pressFocus: true, holdsPressFocus: true, timelineReady: true };

test('a timeline reveal keeps the picture only from a hidden picture, on a host whose requests wait for presses, with a timeline to focus', () => {
  expect(keepsStageOnReveal('timeline', host)).toBe(true);
  expect(keepsStageOnReveal('toggle', host)).toBe(false);
  expect(keepsStageOnReveal(undefined, host)).toBe(false);
  expect(keepsStageOnReveal('timeline', { ...host, visible: true })).toBe(false);
  expect(keepsStageOnReveal('timeline', { ...host, systemFocus: false })).toBe(false);
  expect(keepsStageOnReveal('timeline', { ...host, pressFocus: false })).toBe(false);
  expect(keepsStageOnReveal('timeline', { ...host, holdsPressFocus: false })).toBe(false);
  // A disabled or absent scrubber: a kept picture would hold focus with nothing visible focused.
  expect(keepsStageOnReveal('timeline', { ...host, timelineReady: false })).toBe(false);
});

test('kept, the view stays mounted and focusable with the chrome up; not kept, it goes', () => {
  const tv = { tv: true, upNext: false, failed: false };
  expect(stageInputMounted({ ...tv, visible: false, kept: false })).toBe(true);
  expect(stageInputMounted({ ...tv, visible: true, kept: true })).toBe(true);
  // Kept until the scrubber's focus, a blur away from the view, or the chrome hiding: each clears `kept`.
  expect(stageInputMounted({ ...tv, visible: true, kept: false })).toBe(false);
  expect(stageInputMounted({ ...tv, visible: true, kept: true, upNext: true })).toBe(false);
  expect(stageInputMounted({ ...tv, visible: true, kept: true, failed: true })).toBe(false);
  expect(stageInputMounted({ tv: false, visible: true, kept: false, upNext: false, failed: false })).toBe(true);
  expect(stageInputFocusable(false, false)).toBe(true);
  expect(stageInputFocusable(true, true)).toBe(true);
  expect(stageInputFocusable(true, false)).toBe(false);
});

// The player's hand-offs wait for presses on a host that reports press facts (Apple TV); others keep today's path.
const pressHost = { requestFocus: grantFocus, onPressFact: () => () => {} };

test('only a host that reports press facts holds the player\'s focus requests for presses', () => {
  try {
    expect(playerHoldsPressFocus()).toBe(false);
    setPlayerFocusHost(pressHost);
    expect(playerHoldsPressFocus()).toBe(true);
  } finally {
    setPlayerFocusHost({ requestFocus: grantFocus });
  }
});

test('on a host that holds requests for presses, a picture step opens no timed handoff; without one, it still does', () => {
  try {
    setTvHostFacts({ tvFocus: 'system', tvKeyboard: false, pressFocus: true });
    for (const holds of [true, false]) {
      setPlayerFocusHost(holds ? pressHost : { requestFocus: grantFocus });
      const actions = { visible: false, seekBack: 15, seekForward: 5, wake() {}, seekBy() {} } as unknown as Shortcuts;
      const result = routePressFocusEvent({ eventType: 'right', eventKeyAction: 1, focus: PICTURE_TEST_ID }, actions, null, null, 0);
      expect(result.owner).toBe('picture');
      expect(result.handoff === null).toBe(holds);
      // A side press on a named button after an early blur navigates; it is no seek.
      const calls: string[] = [];
      const shown = { visible: true, seekBack: 15, seekForward: 5, wake: () => calls.push('wake'), seekBy: () => calls.push('seek') } as unknown as Shortcuts;
      const timeline = { focused: false, disabled: false, step: () => calls.push('step') };
      routePressFocusEvent({ eventType: 'left', eventKeyAction: 1, focus: 'player-toggle' }, shown, timeline, result.handoff, 90);
      expect(calls).toEqual(holds ? ['wake'] : ['step']);
    }
  } finally {
    setPlayerFocusHost({ requestFocus: grantFocus });
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});

test('a second side press ending on the kept picture steps again; the timeline\'s pending request, not a new one, moves focus', () => {
  try {
    setTvHostFacts({ tvFocus: 'system', tvKeyboard: false, pressFocus: true });
    setPlayerFocusHost(pressHost);
    const calls: (string | number)[] = [];
    const actions = {
      visible: true, seekBack: 15, seekForward: 5,
      wake: (focus?: string) => calls.push(`wake:${focus}`),
      seekBy: (n: number) => calls.push(n),
    } as unknown as Shortcuts;
    const result = routePressFocusEvent({ eventType: 'right', eventKeyAction: 1, focus: PICTURE_TEST_ID }, actions, null, null, 60);
    expect(result.owner).toBe('picture');
    // A visible chrome keeps nothing new: the timeline's request is retried as presses end (focus-request.ts).
    expect(keepsStageOnReveal('timeline', { ...host, visible: true })).toBe(false);
    expect(calls).toEqual([5, 'wake:timeline']);
  } finally {
    setPlayerFocusHost({ requestFocus: grantFocus });
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});

test('Back hides the controls once the picture\'s request is granted, or has failed or been dropped; a decline waits', () => {
  expect(hidesOnPictureOutcome('granted')).toBe(true);
  expect(hidesOnPictureOutcome('declined')).toBe(false);
  // No way to the picture through the request: hide the old way (the picture's preferred focus takes it).
  expect(hidesOnPictureOutcome('failed')).toBe(true);
  expect(hidesOnPictureOutcome('dropped')).toBe(true);
});

test('while Back hands focus to the picture, its view is mounted and focusable with the controls still up', () => {
  const tv = { tv: true, visible: true, upNext: false, failed: false };
  // chrome.tsx passes `kept || hiding` as kept.
  expect(stageInputMounted({ ...tv, kept: true })).toBe(true);
  expect(stageInputFocusable(true, true)).toBe(true);
});

test('a reveal from the hidden bar knows its timeline from chrome facts, with no scrubber mounted yet', () => {
  // On TV the hidden bar renders no scrubber, so no remote target exists at the reveal: the stage is kept.
  const vod = { blocked: false, live: false, liveSeekable: false, duration: 3600 };
  expect(timelineOnReveal(vod)).toBe(true);
  expect(keepsStageOnReveal('timeline', { ...host, timelineReady: timelineOnReveal(vod) })).toBe(true);
  expect(timelineOnReveal({ ...vod, blocked: true })).toBe(false);
  expect(timelineOnReveal({ ...vod, duration: 0 })).toBe(false);
  expect(timelineOnReveal({ ...vod, live: true })).toBe(false);
  expect(timelineOnReveal({ ...vod, live: true, liveSeekable: true })).toBe(true);
});

test('a kept picture is released once the timeline is no longer a hand-off target', () => {
  const vod = { blocked: false, live: false, liveSeekable: false, duration: 3600 };
  expect(stageStillKept(true, vod)).toBe(true);
  expect(stageStillKept(false, vod)).toBe(false);
  // Playback ended (blocked) before focus moved: ended playback keeps the chrome up, so the picture would stay.
  expect(stageStillKept(true, { ...vod, blocked: true })).toBe(false);
  // The live window stopped being seekable while kept.
  const seekableLive = { ...vod, live: true, liveSeekable: true };
  expect(stageStillKept(true, seekableLive)).toBe(true);
  expect(stageStillKept(true, { ...seekableLive, liveSeekable: false })).toBe(false);
  expect(stageStillKept(true, { ...vod, duration: 0 })).toBe(false);
  // Released, the view is unmounted with the chrome up.
  const tv = { tv: true, visible: true, upNext: false, failed: false };
  expect(stageInputMounted({ ...tv, kept: stageStillKept(true, { ...vod, blocked: true }) })).toBe(false);
});
