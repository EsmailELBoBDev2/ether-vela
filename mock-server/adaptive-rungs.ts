import type { AdaptiveRung, AdaptiveWarmReply } from '@vela/protocol/types';

export const mockAdaptiveLadder = [
  { height: 360, bandwidth: 700_000, copy: false, speed: 2.8 },
  { height: 540, bandwidth: 1_400_000, copy: false, speed: 1.8 },
  { height: 720, bandwidth: 2_600_000, copy: false, speed: 0.8 },
] satisfies AdaptiveRung[];

export function adaptiveMaster(text: string, ladder: readonly AdaptiveRung[]) {
  let variant = 0;
  return text.replace(/^#EXT-X-STREAM-INF:[^\r\n]+/gm, line => {
    const rung = ladder[variant++];
    return rung?.speed === undefined ? line : `${line},X-ETHER-SPEED=${rung.speed}`;
  });
}

export function adaptiveWarm(
  ladder: readonly AdaptiveRung[] | undefined, selector: { variant?: number; height?: number }, cooling: boolean,
): AdaptiveWarmReply {
  if (!ladder?.length) return { warming: false, reason: 'adaptive_unavailable' };
  const rung = selector.variant === undefined ? ladder.find(r => r.height === selector.height) : ladder[selector.variant];
  if (!rung) return { warming: false, reason: 'variant_unavailable' };
  if (rung.copy) return { warming: false, reason: 'warm_not_needed' };
  if (cooling || (rung.speed !== undefined && rung.speed <= 1)) return { warming: false, reason: 'warm_unavailable' };
  return { warming: true };
}
