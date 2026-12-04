import type { ImageLoadEventData } from 'expo-image';

/** Translate the native image's source information to the Expo Image event contract. */
export function imageLoadEvent(
  source: { uri?: string; width?: number; height?: number } | undefined,
  fallbackUri = '',
): ImageLoadEventData {
  return {
    cacheType: 'none',
    source: {
      url: source?.uri ?? fallbackUri,
      width: source?.width ?? 0,
      height: source?.height ?? 0,
      mediaType: null,
    },
  };
}
