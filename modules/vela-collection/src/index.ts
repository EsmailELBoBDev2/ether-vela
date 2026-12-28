import { Platform, type ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { NativeCollectionProps, NativeCollections } from './contract';

export type { NativeCollectionProps, NativeCollections } from './contract';

const supported = (Platform.OS === 'android' || Platform.OS === 'ios')
  && requireOptionalNativeModule<{ supportsHomeGlide?: boolean }>('VelaCollection');
const view = supported ? requireNativeViewManager<NativeCollectionProps>('VelaCollection', 'VelaCollectionView') : undefined;
const HomeGlide = supported && supported.supportsHomeGlide === true && Platform.OS === 'ios' && Platform.isTV
  ? requireNativeViewManager<ViewProps & { reduceMotion: boolean }>('VelaCollection', 'VelaHomeGlideView')
  : undefined;
export const nativeCollections: NativeCollections | undefined = view ? { NativeRows: view, NativeGrid: view, HomeGlide } : undefined;
