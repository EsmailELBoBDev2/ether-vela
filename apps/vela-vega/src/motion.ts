import { settledFrame, type Keyframes, type Motion } from '../../../packages/skin/src/keyframes';
export { documentKeyframes, type Motion } from '../../../packages/skin/src/keyframes';
export { easing } from '../../../packages/skin/src/motion.ts';

// Use the shared final frame where this runtime cannot complete CSS keyframe animations.
export function animation(preset: Motion | undefined, own: Record<string, Keyframes>, still: boolean) {
  return preset && preset.iterations !== 'infinite' ? settledFrame(preset, own, still) : undefined;
}
