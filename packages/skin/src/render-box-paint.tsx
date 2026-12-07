// Backgrounds and effects that need a child view or a mask around a box.
import MaskedView from '@react-native-masked-view/masked-view';
import { BlurView } from 'expo-blur';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import { memo, useMemo, type ComponentType, type ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useHost } from './host';
import { supportsBackdropBlur } from './backdrop-blur';
import { uiOf } from './render-shared';
import type { Effects } from './translate';

/** When blur is unavailable, a colourless scrim uses a veil from the skin's page colour. */
export function Backdrop({ blur, glass }: { blur: number; glass: boolean }) {
  const { doc } = useHost();
  if (!supportsBackdropBlur()) {
    return glass ? null : <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: uiOf(doc).page, opacity: 0.7 }]} />;
  }
  return <BlurView intensity={Math.min(100, Math.round(blur * 2.5))} tint="dark" style={StyleSheet.absoluteFill} />;
}

/** The masked-view package's class types predate React 19's JSX types. */
const Masked = MaskedView as unknown as ComponentType<{ style?: ViewStyle; maskElement: ReactNode; children: ReactNode; pointerEvents?: 'box-none' }>;

interface MaskProps {
  linear?: Effects['mask'];
  radial?: Effects['radialMask'];
  style: Record<string, unknown>;
  children: ReactNode;
}

/** A native gradient mask with the box's geometry, around the box. */
export function Mask({ linear, radial, style, children }: MaskProps) {
  return (
    <Masked pointerEvents="box-none" style={style as ViewStyle} maskElement={linear ? <LinearMask mask={linear} /> : <RadialMask mask={radial!} />}>
      {children}
    </Masked>
  );
}

function LinearMask({ mask }: { mask: NonNullable<Effects['mask']> }) {
  return (
    <LinearGradient
      colors={mask.colors as [string, string, ...string[]]}
      locations={mask.locations as [number, number, ...number[]]}
      start={mask.start}
      end={mask.end}
      style={StyleSheet.absoluteFill}
    />
  );
}

/** An elliptical radial mask, drawn with an SVG gradient stretched over the box. */
function RadialMask({ mask }: { mask: NonNullable<Effects['radialMask']> }) {
  return (
    <Svg style={StyleSheet.absoluteFill} viewBox="0 0 100 100" preserveAspectRatio="none">
      <Defs>
        <RadialGradient
          id="mask"
          cx={mask.centre.x * 100}
          cy={mask.centre.y * 100}
          rx={mask.radius.x * 100}
          ry={mask.radius.y * 100}
          gradientUnits="userSpaceOnUse"
        >
          {mask.colors.map((colour, i) => (
            <Stop key={i} offset={mask.locations[i]} stopColor={colour === 'transparent' ? '#000' : colour}
              stopOpacity={colour === 'transparent' ? 0 : 1} />
          ))}
        </RadialGradient>
      </Defs>
      <Rect x={0} y={0} width={100} height={100} fill="url(#mask)" />
    </Svg>
  );
}

export const BackgroundImage = memo(function BackgroundImage({ src }: { src: string }) {
  const { image } = useHost();
  const source = useMemo(() => image(src), [image, src]);
  return source ? <Image source={source} style={StyleSheet.absoluteFill} contentFit="cover" pointerEvents="none" /> : null;
});
