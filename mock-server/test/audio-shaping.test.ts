import { expect, test } from 'bun:test';
import type { PlaybackRequest } from '@vela/protocol/types';
import { mockAudioShaping } from '../sessions';

const request: PlaybackRequest = {
  titleId: 'title-1-1', idempotencyKey: 'audio-shaping',
  client: { device: { id: 'test', name: 'Test', platform: 'web', appVersion: '1' }, protocolVersions: [0], containers: ['mp4'], videoCodecs: ['h264'],
    audioCodecs: ['aac'], subtitleFormats: [], hls: true, mse: false },
};

test('server shaping respects client declarations and explicit off overrides', () => {
  expect(mockAudioShaping(request)).toEqual({ nightMode: false, dialogueBoost: 'low', loudness: false });
  const audioShaping = { nightMode: true, dialogueBoost: 'off', loudness: true } as const;
  expect(mockAudioShaping({ ...request, audioShaping })).toEqual(audioShaping);
  expect(mockAudioShaping({ ...request, audioShaping,
    client: { ...request.client, features: { audioShaping: { nightMode: true, dialogueBoost: true, loudness: false } } },
  })).toEqual({ nightMode: false, dialogueBoost: 'off', loudness: true });
});
