import { expect, test } from 'bun:test';
import { initialAuth } from '../../../packages/core/src/store/auth';
import { initialDisc } from '../../../packages/core/src/store/disc';
import { initialPlayback } from '../../../packages/core/src/store/playback';
import { initialPreviews } from '../../../packages/core/src/store/previews';
import { canPollOwnerFeatures, OWNER_FEATURE_POLL_MS } from '../src/owner-feature-poll';

const idle = {
  auth: { ...initialAuth, phase: 'signed-in', serverKind: 'ether' } as const,
  playback: initialPlayback,
  disc: initialDisc,
  previews: initialPreviews,
};

test('owner capabilities poll once a minute for a foreground, signed-in Ether client', () => {
  expect(OWNER_FEATURE_POLL_MS).toBe(60_000);
  expect(canPollOwnerFeatures(idle, 'active', false)).toBe(true);
  for (const state of ['background', 'inactive', null]) {
    expect(canPollOwnerFeatures(idle, state, false)).toBe(false);
  }
  expect(canPollOwnerFeatures({ ...idle, auth: { ...idle.auth, phase: 'signed-out' } }, 'active', false)).toBe(false);
  expect(canPollOwnerFeatures({ ...idle, auth: { ...idle.auth, serverKind: 'plex' } }, 'active', false)).toBe(false);
});

test('owner capability polling skips sessions and playback preparation', () => {
  for (const phase of ['starting', 'preparing'] as const) {
    expect(canPollOwnerFeatures({ ...idle, playback: { ...idle.playback, phase } }, 'active', false)).toBe(false);
  }
  expect(canPollOwnerFeatures({ ...idle, playback: { ...idle.playback, phase: 'playing', sessionId: 'watch' } }, 'active', false)).toBe(false);
  expect(canPollOwnerFeatures({ ...idle, disc: { ...idle.disc, status: 'starting' } }, 'active', false)).toBe(false);
  expect(canPollOwnerFeatures({ ...idle, previews: { ...idle.previews, url: 'preview' } }, 'active', false)).toBe(false);
  expect(canPollOwnerFeatures(idle, 'active', true)).toBe(false);
  expect(canPollOwnerFeatures(idle, 'active', false)).toBe(true);
});
