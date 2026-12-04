import { memo, useMemo, useState } from 'react';
import { Image, processColor, StyleSheet, View, type ImageStyle, type ImageURISource, type ViewStyle } from 'react-native';
export { LinearGradient } from '@amazon-devices/expo-linear-gradient';
import { gradientPixels } from './gradient-pixels';
import { gradientPng } from './gradient-png';
import Svg, { Defs, LinearGradient as SvgLinear, RadialGradient as SvgRadial, Rect, Stop } from 'react-native-svg';
import { linearGradient, radialGradient, splitTop, type LinearGradient as Linear, type RadialGradient as Radial } from '../../../packages/skin/src/css';

type Gradient = Linear | Radial;

const VectorGradient = memo(function VectorGradient({ gradients }: { gradients: readonly Gradient[] }) {
  if (!gradients.length) return null;
  return <Svg pointerEvents="none" style={StyleSheet.absoluteFill} width="100%" height="100%"
    viewBox="0 0 100 100" preserveAspectRatio="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <Defs>
      {gradients.map((gradient, i) => {
        const id = `paint-${i}`;
        const stops = gradient.colors.map((color, index) => {
          // Vega's SVG gradient derives alpha from stopOpacity, replacing the color's alpha.
          const argb = processColor(color);
          const opacity = typeof argb === 'number' ? (argb >>> 24) / 255 : 1;
          return <Stop key={index} offset={gradient.locations[index]} stopColor={color} stopOpacity={opacity} />;
        });
        return 'radius' in gradient
          ? <SvgRadial key={id} id={id} gradientUnits="userSpaceOnUse"
            cx={gradient.centre.x * 100} cy={gradient.centre.y * 100}
            rx={gradient.radius.x * 100} ry={gradient.radius.y * 100}>{stops}</SvgRadial>
          : <SvgLinear key={id} id={id} gradientUnits="userSpaceOnUse"
            x1={gradient.start.x * 100} y1={gradient.start.y * 100}
            x2={gradient.end.x * 100} y2={gradient.end.y * 100}>{stops}</SvgLinear>;
      })}
    </Defs>
    {gradients.map((_, i) => <Rect key={i} width={100} height={100} fill={`url(#paint-${i})`} />)}
  </Svg>;
});

// Normalized textures are independent of view size. A feather repeated across a shelf
// can reuse the same image, even as its cards change shape.
const textures = new Map<string, ImageURISource>();
const TEXTURE_LIMIT = 32;

function texture(key: string, layers: readonly Gradient[]): ImageURISource {
  const cached = textures.get(key);
  if (cached) {
    textures.delete(key);
    textures.set(key, cached);
    return cached;
  }

  const pixels = gradientPixels(layers, color => {
    const value = processColor(color);
    return typeof value === 'number' ? value : undefined;
  });
  const png = gradientPng(pixels);
  let binary = '';
  for (let offset = 0; offset < png.length; offset += 4096) {
    binary += String.fromCharCode(...png.subarray(offset, offset + 4096));
  }
  const source = { uri: `data:image/png;base64,${btoa(binary)}`, width: pixels.width, height: pixels.height };
  textures.set(key, source);
  if (textures.size > TEXTURE_LIMIT) textures.delete(textures.keys().next().value!);
  return source;
}

const GradientSurface = memo(function GradientSurface({ cacheKey, gradients }: {
  cacheKey: string;
  gradients: readonly Gradient[];
}) {
  const [failed, setFailed] = useState<string>();
  if (!gradients.length) return null;
  if (failed === cacheKey) return <VectorGradient gradients={gradients} />;
  return <Image {...imageInteraction} style={[StyleSheet.absoluteFill, stretch]} resizeMode="stretch"
    accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    source={texture(cacheKey, gradients)} onError={() => setFailed(cacheKey)} />;
});
// Kepler implements pointerEvents on its Image host view.
const imageInteraction = { pointerEvents: 'none' } as const;
const stretch: ImageStyle = { width: '100%', height: '100%' };

const CssGradient = memo(function CssGradient({ image }: { image: string }) {
  // CSS lists the frontmost layer first. SVG paints in the opposite order.
  const gradients = useMemo(() => splitTop(image, 'comma').reverse().flatMap(layer => {
    const gradient = linearGradient(layer) ?? radialGradient(layer);
    return gradient ? [gradient] : [];
  }), [image]);
  return <GradientSurface cacheKey={image} gradients={gradients} />;
});

export function paintBackground(backgroundImage: unknown, style: ViewStyle) {
  if (typeof backgroundImage !== 'string' || !backgroundImage.includes('gradient(')) return null;
  const { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius } = style;
  const paint = <CssGradient image={backgroundImage} />;
  if (!borderRadius && !borderTopLeftRadius && !borderTopRightRadius && !borderBottomLeftRadius && !borderBottomRightRadius) return paint;
  return <View pointerEvents="none"
    style={[StyleSheet.absoluteFill, { overflow: 'hidden', borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius }]}>
    {paint}
  </View>;
}
