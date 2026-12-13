// The picture's input view (chrome.tsx `player-stage-input`) through a timeline reveal, on a host whose
// focus requests wait for remote presses (Apple TV). Pure.
//
// On tvOS a side press on the hidden picture steps and reveals the timeline. Moving focus from the
// picture to the timeline cancels any press that began on the picture and has not ended, inside UIKit.
// The timeline then asks for focus through the guarded request (focus-request.ts), which waits while a
// press that began in the player is down. For that the picture's view must still be there when the
// timeline asks, so a timeline reveal keeps it, mounted and focusable but not preferred, until focus has
// left it (its blur) or the chrome hides.
import type { Reveal } from './bars';

/** Whether a reveal keeps the picture's view: a timeline reveal from the hidden picture, on a host that
 * moves focus itself and whose focus requests wait for presses, with a timeline that can take focus.
 * Without one, a kept view would hold focus on an invisible picture. */
export function keepsStageOnReveal(reveal: Reveal | undefined, facts: {
  visible: boolean; systemFocus: boolean; pressFocus: boolean; holdsPressFocus: boolean; timelineReady: boolean;
}): boolean {
  return reveal === 'timeline' && !facts.visible && facts.systemFocus && facts.pressFocus && facts.holdsPressFocus && facts.timelineReady;
}

export function stageInputMounted(facts: { tv: boolean; visible: boolean; kept: boolean; upNext: boolean; failed: boolean }): boolean {
  if (facts.upNext || facts.failed) return false;
  return !facts.tv || !facts.visible || facts.kept;
}

/** On TV the view is a focus destination while the chrome is hidden or the view is kept. */
export function stageInputFocusable(visible: boolean, kept: boolean): boolean {
  return !visible || kept;
}


/** Whether the revealed bar will have a timeline that can take focus, from the chrome's own facts. Not
 * from the scrubber's remote target: on TV the hidden bar renders no scrubber (bars.tsx FocusZone), so
 * at a reveal from the hidden picture it is not mounted yet. */
/** Whether a kept view is still kept, from the chrome's current facts: once the timeline is no longer a
 * hand-off target (playback ended, the live window stopped being seekable), the view goes, rather than
 * holding focus on an invisible picture under a chrome that may never hide (ended playback holds it). */
export function stageStillKept(kept: boolean, facts: { blocked: boolean; live: boolean; liveSeekable: boolean; duration: number }): boolean {
  return kept && timelineOnReveal(facts);
}

export function timelineOnReveal(facts: { blocked: boolean; live: boolean; liveSeekable: boolean; duration: number }): boolean {
  if (facts.blocked) return false;
  return facts.live ? facts.liveSeekable : facts.duration > 0;
}

/** Back with the controls up, on a host whose requests wait for presses: the controls stay until the
 * picture's request is answered. A decline (a press is down) waits for the retry; anything else hides
 * them: granted, or no way through the request (the picture's preferred focus then takes it). */
export function hidesOnPictureOutcome(outcome: 'granted' | 'declined' | 'failed' | 'dropped'): boolean {
  return outcome !== 'declined';
}
