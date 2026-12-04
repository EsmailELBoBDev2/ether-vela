export type ClientLaunchStartupPhase = 'loading' | 'downloading' | 'starting';

/** Future or missing phases preserve the progress already shown by the host. */
export function clientLaunchStartupPhase(payload: unknown, previous?: ClientLaunchStartupPhase): ClientLaunchStartupPhase | undefined {
  if (typeof payload !== 'object' || payload === null || !('phase' in payload)) return previous;
  const { phase } = payload;
  return phase === 'loading' || phase === 'downloading' || phase === 'starting' ? phase : previous;
}
