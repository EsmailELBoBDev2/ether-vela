import { Image, type ImageSource } from 'expo-image';
import { artworkPresentation, type ArtworkFit } from '../../artwork-fit';

export interface HeroLayerProps {
  source: ImageSource | number | undefined;
  blurred?: boolean;
  fit?: ArtworkFit;
  onError(): void;
  onLoad(): void;
}

export function ExpoHeroLayer({ source, blurred, fit, onError, onLoad }: HeroLayerProps) {
  const { frame, contentFit } = artworkPresentation(fit);
  return <Image source={source} contentFit={contentFit} blurRadius={blurred ? 55 : undefined}
    style={[frame, blurred && { transform: [{ scale: 1.15 }] }]} onError={onError} onLoad={onLoad} />;
}

