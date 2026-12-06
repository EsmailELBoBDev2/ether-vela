import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/player-api';
import { playbackSkip } from '../src/widgets/player/skip-model';

const markers: PlaybackPlan['markers'] = [
  { kind: 'intro', startSeconds: 5, endSeconds: 25 },
  { kind: 'credits', startSeconds: 100, endSeconds: 110 },
  { kind: 'credits', startSeconds: 115, endSeconds: 120, final: true },
];

test('the two skip modes are independent and Button keeps the Next episode action', () => {
  expect(playbackSkip(markers, 5, { skipIntro: 'off', skipCredits: 'button' }, true, null, new Set())).toBeNull();
  expect(playbackSkip(markers, 115, { skipIntro: 'off', skipCredits: 'button' }, true, null, new Set()))
    .toEqual({ mode: 'button', action: { kind: 'next' } });
});

test('automatic seeks once per range and lets Up Next handle the final credits', () => {
  const choices = { skipIntro: 'automatic', skipCredits: 'automatic' } as const;
  const start = { seconds: 115, source: 'credits' } as const;
  const skipped = new Set<string>();
  for (const [position, end] of [[5, 25], [100, 110]] as const) {
    const result = playbackSkip(markers, position, choices, true, start, skipped);
    expect(result?.action).toMatchObject({ toSeconds: end });
    if (result?.mode === 'automatic') skipped.add(result.key);
    expect(playbackSkip(markers, position, choices, true, start, skipped)).toBeNull();
  }
  expect(playbackSkip(markers, 115, choices, true, start, skipped)).toBeNull();
  expect(playbackSkip(markers, 115, choices, true, null, skipped)?.action).toEqual({ kind: 'credits', toSeconds: 120 });
});
