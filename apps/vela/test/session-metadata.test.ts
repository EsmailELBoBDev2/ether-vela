import { expect, test } from 'bun:test';
import type { AudioState, Card } from '@vela/core';
import { sessionMetadata } from '../src/media/session-metadata';

test('system media metadata follows the active track in playback order', () => {
  const items = [
    { id: 'first', name: 'First', poster: '/art/first', media: { class: 'music', byline: 'Artist', parent: { name: 'Album' } } },
    { id: 'second', name: 'Second', media: { class: 'music', byline: 'Another artist' } },
  ] as Card[];
  const queue: NonNullable<AudioState['queue']> = {
    items, order: [1, 0], at: 0, shuffle: true, repeat: 'off', source: { id: 'mix', name: 'Mix' },
  };
  expect(sessionMetadata(queue)).toEqual({
    title: 'Second', artist: 'Another artist', album: 'Mix', artwork: '', spoken: false,
  });
  expect(sessionMetadata({ ...queue, at: 1 })).toEqual({
    title: 'First', artist: 'Artist', album: 'Album', artwork: '/art/first', spoken: false,
  });
  expect(sessionMetadata(null)).toBeNull();
});
