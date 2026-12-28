import { Platform } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { NativeCollectionProps, NativeCollections } from './contract';

export type { NativeCollectionProps, NativeCollections } from './contract';

const supported = (Platform.OS === 'android' || Platform.OS === 'ios')
  && requireOptionalNativeModule('VelaCollection');
const view = supported ? requireNativeViewManager<NativeCollectionProps>('VelaCollection', 'VelaCollectionView') : undefined;
export const nativeCollections: NativeCollections | undefined = view ? { NativeRows: view, NativeGrid: view } : undefined;
