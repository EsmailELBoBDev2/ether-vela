/** Opt-in profiling uses the same release runtime as ordinary Vela. Query text stays in memory. */
const releaseTiming = process.env.EXPO_PUBLIC_VELA_SEARCH_TIMING === '1';
export const searchProfileEnabled = process.env.EXPO_PUBLIC_VELA_SEARCH_PROFILE === '1';
export const searchTimingEnabled = releaseTiming || searchProfileEnabled || (typeof __DEV__ === 'boolean' && __DEV__);

let active: { startedAt: number; generation: number } | undefined;
export const currentSearchTrace = () => active;

let input: { text: string; at: number } | undefined;

export function markSearchInput(text: string, nativeTime?: number): void {
  if (!searchTimingEnabled) return;
  const bridgeMs = nativeTime === undefined ? 0 : Math.max(0, Date.now() - nativeTime);
  input = { text, at: performance.now() - bridgeMs };
  if (text.trim()) markSearchTiming(input.at, 0, 'input', { bridgeMs });
}

export function searchStartedAt(text: string): number | undefined {
  if (!searchTimingEnabled) return undefined;
  const recent = input;
  input = undefined;
  return recent?.text === text ? recent.at : performance.now();
}

export function markSearchTiming(
  startedAt: number | undefined, generation: number, event: string, fields?: Record<string, number | string | boolean>,
): void {
  if (startedAt === undefined) return;
  if (searchProfileEnabled && event === 'store') active = fields?.queryLength === 0 ? undefined : { startedAt, generation };
  const line = 'VELA_SEARCH_TIMING ' + JSON.stringify({
    event, generation, ms: Math.round(performance.now() - startedAt), ...fields,
  });
  // The Apple release app sets React Native's minimum log level to warning.
  if (releaseTiming || searchProfileEnabled) console.warn(line);
  else console.info(line);
}
