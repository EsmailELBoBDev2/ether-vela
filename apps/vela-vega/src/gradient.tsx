import { memo, useMemo } from 'react';
import { processColor, StyleSheet, View, type ColorValue, type ViewProps, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient as SvgLinear, RadialGradient as SvgRadial, Rect, Stop } from 'react-native-svg';
import { linearGradient, radialGradient, splitTop, type LinearGradient as Linear, type RadialGradient as Radial } from '../../../packages/skin/src/css';

type Gradient = (Omit<Linear, 'colors'> | Omit<Radial, 'colors'>) & { colors: readonly ColorValue[] };

const GradientSurface = memo(function GradientSurface({ gradients }: { gradients: readonly Gradient[] }) {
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

const CssGradient = memo(function CssGradient({ image }: { image: string }) {
  // CSS lists the frontmost layer first. SVG paints in the opposite order.
  const gradients = useMemo(() => splitTop(image, 'comma').reverse().flatMap(layer => {
    const gradient = linearGradient(layer) ?? radialGradient(layer);
    return gradient ? [gradient] : [];
  }), [image]);
  return <GradientSurface gradients={gradients} />;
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

type Point = { x: number; y: number } | readonly [number, number];
const point = (value: Point | undefined, fallback: Linear['start']): Linear['start'] =>
  !value ? fallback : 'x' in value ? value : { x: value[0], y: value[1] };

interface LinearGradientProps extends ViewProps {
  colors: readonly ColorValue[];
  locations?: readonly number[] | null;
  start?: Point | null;
  end?: Point | null;
}

export function LinearGradient({ colors, locations, start, end, children, ...props }: LinearGradientProps) {
  const gradients = useMemo(() => [{
    colors,
    locations: colors.map((_, i) => locations?.[i] ?? i / Math.max(1, colors.length - 1)),
    start: point(start ?? undefined, { x: 0.5, y: 0 }),
    end: point(end ?? undefined, { x: 0.5, y: 1 }),
  }], [colors, locations, start, end]);
  return <View {...props}><GradientSurface gradients={gradients} />{children}</View>;
}
