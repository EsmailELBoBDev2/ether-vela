import { expect, test } from 'bun:test';
import { defaultPlaybackChoices } from '@vela/core';
import type { PlaybackPlan } from '@vela/player-api';
import { playbackSkip } from '../src/widgets/player/skip-model';

const markers: PlaybackPlan['markers'] = [
  { kind: 'intro', startSeconds: 5, endSeconds: 25 },
  { kind: 'recap', startSeconds: 30, endSeconds: 40 },
  { kind: 'preview', startSeconds: 90, endSeconds: 100 },
  { kind: 'credits', startSeconds: 100, endSeconds: 110 },
  { kind: 'credits', startSeconds: 115, endSeconds: 120, final: true },
];

test('intro and credits choices are independent and Button keeps the Next episode action', () => {
  expect(playbackSkip(markers, 5, { ...defaultPlaybackChoices, skipIntro: 'off' }, true, null, new Set())).toBeNull();
  expect(playbackSkip(markers, 115, { ...defaultPlaybackChoices, skipIntro: 'off' }, true, null, new Set()))
    .toEqual({ mode: 'button', action: { kind: 'next' } });
});

test('automatic seeks once per range and lets Up Next handle the final credits', () => {
  const choices = { ...defaultPlaybackChoices, skipIntro: 'automatic', skipCredits: 'automatic', skipRecap: 'automatic', skipPreview: 'automatic' } as const;
  const start = { seconds: 115, source: 'credits' } as const;
  const skipped = new Set<string>();
  for (const [position, end] of [[5, 25], [30, 40], [90, 100], [100, 110]] as const) {
    const result = playbackSkip(markers, position, choices, true, start, skipped);
    expect(result?.action).toMatchObject({ toSeconds: end });
    if (result?.mode === 'automatic') skipped.add(result.key);
    expect(playbackSkip(markers, position, choices, true, start, skipped)).toBeNull();
  }
  expect(playbackSkip(markers, 115, choices, true, start, skipped)).toBeNull();
  expect(playbackSkip(markers, 115, choices, true, null, skipped)?.action).toEqual({ kind: 'credits', toSeconds: 120 });
});

test('recap and preview each honor their own Button and Off choices', () => {
  const skip = (position: number, choices = defaultPlaybackChoices) =>
    playbackSkip(markers, position, choices, true, null, new Set());
  expect(skip(30)).toEqual({ mode: 'button', action: { kind: 'recap', toSeconds: 40 } });
  expect(skip(90)).toEqual({ mode: 'button', action: { kind: 'preview', toSeconds: 100 } });
  expect(skip(30, { ...defaultPlaybackChoices, skipRecap: 'off' })).toBeNull();
  expect(skip(90, { ...defaultPlaybackChoices, skipPreview: 'off' })).toBeNull();
});
