import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import type { TileArtwork } from '@vela/skin/src/host';

const native = requireOptionalNativeModule<Pick<TileArtwork, 'download'>>('VelaArtwork');
export const tileArtwork: TileArtwork | undefined = native ? {
  View: requireNativeViewManager<React.ComponentProps<TileArtwork['View']>>('VelaArtwork'),
  download: uri => native.download(uri),
} : undefined;
