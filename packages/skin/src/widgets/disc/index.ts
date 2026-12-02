// Public exports for the shared disc menu scene renderer primitive.
export {
  DiscScene,
  SCENE_CROSSFADE_MS,
  type DiscSceneBackgroundProps,
  type DiscSceneHandle,
  type DiscSceneProps,
} from './scene';
export {
  DiscSceneContext,
  DiscSceneProvider,
  DiscSceneWidget,
  useDiscSceneContext,
  type DiscSceneContextValue,
} from './context';
export {
  aspectRatioOf,
  hitTestButton,
  hitTestStage,
  insetsFromViewport,
  scaleRect,
  sceneFrame,
  spriteCropRect,
  spriteScalingMode,
  stageSizeFromViewport,
  ZERO_INSETS,
  type AtlasSize,
  type DiscBox,
  type DiscInsets,
  type DiscScalingMode,
  type SceneFrame,
  type SpriteCrop,
} from './layout';
export {
  buttonLabel,
  buttonSprite,
  collectAtlasUrls,
  nextFrameDelayMs,
  resolveInitialFocus,
  spriteDurationMs,
  spriteFrame,
  type ButtonVisualState,
} from './clock';
export {
  buttonForDigit,
  digitOfKey,
  mapKeyboardKey,
  mapRemoteKey,
  resolveSceneKey,
  type NextButtonFn,
  type SceneKeyResolution,
} from './keys';
export {
  createDefaultSoundPlayer,
  resolveSoundUrl,
  type DiscSceneSoundPlayer,
} from './sound';
export {
  DISC_SCALING_CSS,
  ensureDiscScalingStyles,
  getAtlasSize,
  resetAtlasCache,
  setAtlasSize,
  subscribeAtlasSize,
} from './atlas';
export type { DiscAssetResolver } from './sprite';

export { DiscOpening } from './opening';
