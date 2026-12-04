import type { VelaPlayerProps } from '@vela/player-api';

/** In-page surfaces must be composited inside the page, even when the host owns Watch. */
export type PlaybackSurface = 'embedded' | 'watch';

export function playbackSurface(props: Pick<VelaPlayerProps, 'ambient' | 'tile' | 'systemMediaControls'>): PlaybackSurface {
  return props.ambient || props.tile !== undefined || props.systemMediaControls === false ? 'embedded' : 'watch';
}

/** Use one engine decision for mounting a surface and declaring what it can play. */
export function playbackEngine<T>(surface: PlaybackSurface, browser: T, nativeWatch: T | undefined): T {
  return surface === 'watch' && nativeWatch !== undefined ? nativeWatch : browser;
}
