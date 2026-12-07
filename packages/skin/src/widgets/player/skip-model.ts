import { markerAt, skipAction, type PlaybackChoices } from '@vela/core';
import type { PlaybackPlan } from '@vela/player-api';
import type { UpNextStart } from './up-next-model';

const skipChoice = {
  intro: 'skipIntro',
  credits: 'skipCredits',
  recap: 'skipRecap',
  preview: 'skipPreview',
} as const;

/** The action at the current position, if playback has not ended. */
export function skipHere(markers: PlaybackPlan['markers'], position: number, ended: boolean, hasNext: boolean) {
  return ended ? null : skipAction(markers, position, hasNext);
}

export function playbackSkip(
  markers: PlaybackPlan['markers'],
  position: number,
  choices: Pick<PlaybackChoices, (typeof skipChoice)[keyof typeof skipChoice]>,
  hasNext: boolean,
  upNextStart: UpNextStart | null,
  skipped: ReadonlySet<string>,
) {
  const marker = markerAt(markers, position);
  if (!marker) return null;
  const mode = choices[skipChoice[marker.kind]];
  if (mode === 'off') return null;
  if (mode === 'button') {
    const action = skipHere(markers, position, false, hasNext);
    return action && { mode, action };
  }
  // When autoplay owns the tail, leave its countdown and confirmation to Up Next.
  if (marker.kind === 'credits' && upNextStart?.source === 'credits' && upNextStart.seconds === marker.startSeconds) return null;
  const key = JSON.stringify([marker.kind, marker.startSeconds, marker.endSeconds]);
  if (skipped.has(key)) return null;
  const action = skipHere(markers, position, false, false);
  return action && action.kind !== 'next' ? { mode, key, action } : null;
}
