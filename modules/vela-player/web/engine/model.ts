import type { Rendition } from '@vela/player-api/model';
export type * from '@vela/player-api/model';

export function codecKnown(rendition: Rendition) {
  return rendition.codecStatus !== 'pending' && /codecs="[^"]+"/.test(rendition.mime);
}
