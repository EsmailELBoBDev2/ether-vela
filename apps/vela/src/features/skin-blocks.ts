import type { FeatureBlockRegistry } from '@vela/skin/src/blocks/registry';
import { RecapFeature } from './recap';

export const featureBlocks = { recap: RecapFeature } satisfies FeatureBlockRegistry;
