import { expect, test } from 'bun:test';
import { reopenedOther, showsKind, withoutKinds, type TrackPick, type TracksCommand } from '../src/store/playback/track-pick';
import type { PlaybackPlan } from '../src/wire';

const command: TracksCommand = {
  kind: 'tracks', sourceGeneration: 2, seekGeneration: 1, idempotencyKey: 'select',
  audioTrackId: 'french', subtitleTrackId: null,
};

test('a partial track retry preserves explicit subtitle Off and both generations', () => {
  const retry = withoutKinds(command, { audio: true });
  expect(retry).toMatchObject({ sourceGeneration: 2, seekGeneration: 1, idempotencyKey: 'select', subtitleTrackId: null });
  expect(retry.audioTrackId).toBeUndefined();
  expect(showsKind({ selectedAudioTrackId: 'french' } as PlaybackPlan, retry, 'audio')).toBe(false);
  expect(showsKind({} as PlaybackPlan, retry, 'subtitle')).toBe(true);
});

test('the first different selection on a newer reopen does not confirm an earlier choice', () => {
  const pick = {
    command,
    recorded: { audio: 2, subtitle: 2 },
    first: {
      audio: { id: 'english', sourceGeneration: 3 },
      subtitle: { id: 'english', sourceGeneration: 2 },
    },
  } as TrackPick;
  expect(reopenedOther(pick, 'audio')).toBe(true);
  expect(reopenedOther(pick, 'subtitle')).toBe(false);
  pick.first.subtitle = { id: null, sourceGeneration: 3 };
  expect(reopenedOther(pick, 'subtitle')).toBe(false);
});
