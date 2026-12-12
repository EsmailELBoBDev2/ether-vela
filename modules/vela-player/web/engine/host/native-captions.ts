import type { HostContext } from './state';

export function nativeCaptions(context: HostContext) {
  if (context.media.backend !== 'native-hls' || context.media.runtime) return [];
  return Array.from(context.surface.video.textTracks ?? [])
    .filter(track => track.kind === 'captions')
    .map((track, index) => ({
      track,
      fact: { id: `native-hls-cc-${index}`, label: track.label, language: track.language, codec: 'closed-captions' },
    }));
}

export function applyNativeCaptions(context: HostContext): boolean {
  let selected = false;
  for (const { track, fact } of nativeCaptions(context)) {
    const show = context.tracks.subtitle === fact.id;
    const mode = show ? 'showing' : 'disabled';
    if (track.mode !== mode) track.mode = mode;
    selected ||= show;
  }
  return selected;
}
