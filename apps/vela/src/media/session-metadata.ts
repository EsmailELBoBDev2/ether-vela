import { currentInQueue, type AudioState } from '@vela/core';

/** The queue supplies the same Now Playing description to every host. */
export function sessionMetadata(queue: AudioState['queue']) {
  const item = currentInQueue(queue);
  if (!item) return null;
  const media = item.media;
  return {
    title: item.name,
    artist: media?.byline ?? '',
    album: media?.parent?.name ?? queue?.source?.name ?? '',
    artwork: item.poster ?? '',
    spoken: media?.class === 'audiobook' || media?.class === 'podcast',
  };
}
