interface HandoffClock {
  position: number;
  speed: number;
  state: string;
}

/** Delay until the outgoing picture reaches the first decoded frame of the replacement.
 * Only extrapolate within one snapshot interval. */
export function watchHandoffWaitMs(previous: HandoffClock | undefined, firstFrame: number, elapsedMs: number): number {
  if (!previous || previous.state !== 'playing') return 0;
  const speed = previous.speed > 0 ? previous.speed : 1;
  const position = previous.position + Math.min(1000, Math.max(0, elapsedMs)) / 1000 * speed;
  return Math.max(0, (firstFrame - position - 0.15) * 1000 / speed);
}
