import { Image as NativeImage, View, type ImageProps, type ViewProps } from 'react-native';

import { SvgXml } from 'react-native-svg';

export function BlurView({ intensity, tint, style, ...props }: ViewProps & { intensity?: number; tint?: string }) {
  const alpha = Math.min(0.8, Math.max(0.15, (intensity ?? 50) / 100));
  const rgb = tint === 'light' ? '255,255,255' : '0,0,0';
  return <View {...props} style={[{ backgroundColor: `rgba(${rgb},${alpha})` }, style]} />;
}

type Fit = 'contain' | 'cover' | 'fill' | 'none' | 'scale-down';
const resize: Record<Fit, ImageProps['resizeMode']> = {
  contain: 'contain', cover: 'cover', fill: 'stretch', none: 'center', 'scale-down': 'contain',
};
export function Image({ source, contentFit = 'cover', ...props }: Omit<ImageProps, 'source'> & {
  source?: ImageProps['source'] | string; contentFit?: Fit;
}) {
  const uri = typeof source === 'string' ? source : source && 'uri' in Object(source) ? (source as { uri?: string }).uri : undefined;
  if (uri?.startsWith('data:image/svg+xml,')) {
    const xml = decodeURIComponent(uri.slice('data:image/svg+xml,'.length));
    // The shared grain textures use SVG filter nodes absent from this system bundle.
    if (/<filter\b/i.test(xml)) return null;
    return <View style={props.style}><SvgXml xml={xml} width="100%" height="100%" /></View>;
  }
  return <NativeImage {...props} source={typeof source === 'string' ? { uri: source } : source} resizeMode={resize[contentFit]} />;
}
Image.prefetch = (urls: string | string[]) => Promise.all([urls].flat().map(url => NativeImage.prefetch(url))).then(results => results.every(Boolean));

export const Asset = { fromModule: (id: number) => NativeImage.resolveAssetSource(id) ?? { uri: '' } };
export async function loadAsync() { throw new Error('Dynamic font registration unavailable on Vega RN 0.83'); }
