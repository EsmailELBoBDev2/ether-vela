const PLAYBACK_ROUTES = new Set(['watch/[id]', 'play/app/[id]', 'disc/[id]', 'multiview']);

/** These routes take the whole viewport. Transparent detail and reader routes keep their backdrop. */
export function coveredByPlayback(route: string, segments: readonly string[]): boolean {
  const active = segments.join('/');
  return route !== active && PLAYBACK_ROUTES.has(active) && !PLAYBACK_ROUTES.has(route);
}
