/** Launch is a one-way latch, independent of routes, refreshes and later sign-ins. It leaves as
 * soon as the app behind it is ready, however far its animation got: it covers a wait, never adds one. */
export type LaunchStage = 'waiting' | 'exit' | 'done';

export function advanceLaunch(stage: LaunchStage, event: 'ready' | 'finish'): LaunchStage {
  if (stage === 'waiting' && event === 'ready') return 'exit';
  if (stage === 'exit' && event === 'finish') return 'done';
  return stage;
}
/** The longest the cover waits for a ready page to be drawn. */
export const LAUNCH_DRAW_LIMIT_MS = 4000;
export { searchlightGeometry } from '@vela/skin/src/widgets/common/searchlight-geometry';
export function launchReady(phase: string, load: string, fonts: boolean, authRoute: boolean, docError: boolean, homeSlow = false, searching = false, routeReady = false): boolean {
  return fonts && (docError || ((phase === 'signed-out' || phase === 'offline') && authRoute) ||
    (phase === 'signed-in' && (routeReady || searching || load === 'ready' || load === 'failed' || homeSlow)));
}

/** The first completed load releases the route host. Subsequent loads keep it mounted and
 * advance the revision on completion so native text can pick up newly registered fonts. */
export function fontLoadRevision(revision: number, phase: 'loading' | 'settled'): number {
  return phase === 'settled' ? revision + 1 : revision;
}
