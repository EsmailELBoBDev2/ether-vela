import { createContext, forwardRef, type ComponentProps, type ComponentRef } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { setNativeProps, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useEvent, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import { liteRender } from './device-tier';
import { supportsImperativeNativeProps } from './tv-focus';

type PressProps = ComponentProps<typeof Pressable>;
type PressRef = ComponentRef<typeof Pressable>;
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface GroupPaintState {
  focus: SharedValue<boolean | null>;
  hover: boolean;
  childFocused?: boolean;
  hideFocus?: boolean;
}

export const GroupFocusPaint = createContext<GroupPaintState | null>(null);

const WorkletPressable = forwardRef<PressRef, PressProps & { paint: SharedValue<boolean | null> }>(
  function WorkletPressable({ paint, onFocus, onBlur, ...props }, ref) {
    const focusEvent = useEvent(event => {
      'worklet';
      paint.value = event.eventName === 'onFocus';
    }, ['onFocus', 'onBlur'], true);
    return <AnimatedPressable {...props} ref={ref} onFocus={focusEvent as never}
      onFocusCapture={onFocus as never} onBlurCapture={onBlur as never} />;
  },
);

export const FocusPressable = forwardRef<PressRef, PressProps & { paint?: SharedValue<boolean | null> | null }>(
  function FocusPressable({ paint, ...props }, ref) {
    return paint ? <WorkletPressable {...props} paint={paint} ref={ref} /> : <Pressable {...props} ref={ref} />;
  },
);

type Outline = Pick<ViewStyle, 'outlineColor' | 'outlineOffset' | 'outlineStyle' | 'outlineWidth'>;
export type PaintStyle = Outline & Pick<ViewStyle, 'boxShadow' | 'opacity' | 'transform'>;

export interface FocusPaint {
  focus: SharedValue<boolean | null>;
  idle: PaintStyle;
  selected: PaintStyle;
  reactFocused?: boolean;
  childFocused?: boolean;
  hideFocus?: boolean;
}

type FocusPaintFrameProps = ComponentProps<typeof View> & { paint: FocusPaint };

export function FocusPaintFrame(props: FocusPaintFrameProps) {
  const { idle, selected } = props.paint;
  if (liteRender() && supportsImperativeNativeProps() && !idle.boxShadow?.length && !selected.boxShadow?.length) {
    const style = StyleSheet.flatten(props.style) ?? {};
    const clipsArtwork = style.overflow === 'hidden' && !!(idle.outlineWidth || selected.outlineWidth);
    if (!clipsArtwork || style.aspectRatio !== undefined) {
      return <StaticFocusPaintFrame {...props} style={style} clipsArtwork={clipsArtwork} />;
    }
  }
  return <AnimatedFocusPaintFrame {...props} />;
}

/** Give both outlines fixed native geometry. Focus only changes RenderNode properties. */
function StaticFocusPaintFrame({ paint, style, clipsArtwork, children, ...props }: FocusPaintFrameProps & {
  style: ViewStyle;
  clipsArtwork: boolean;
}) {
  const frame = useAnimatedRef<ComponentRef<typeof View>>();
  const idleRing = useAnimatedRef<ComponentRef<typeof View>>();
  const selectedRing = useAnimatedRef<ComponentRef<typeof View>>();
  const { focus, idle, selected, reactFocused, childFocused, hideFocus } = paint;
  const initiallySelected = !!((childFocused || reactFocused) && !hideFocus);
  const idleMotion = { transform: idle.transform ?? style.transform ?? [], opacity: idle.opacity ?? style.opacity ?? 1 };
  const selectedMotion = { transform: selected.transform ?? style.transform ?? [], opacity: selected.opacity ?? style.opacity ?? 1 };
  const initial = initiallySelected ? selectedMotion : idleMotion;
  const sameOutline = idle.outlineWidth === selected.outlineWidth && idle.outlineColor === selected.outlineColor
    && idle.outlineStyle === selected.outlineStyle && idle.outlineOffset === selected.outlineOffset;
  const { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius,
    borderTopStartRadius, borderTopEndRadius, borderBottomStartRadius, borderBottomEndRadius } = style;
  const corners = { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius,
    borderTopStartRadius, borderTopEndRadius, borderBottomStartRadius, borderBottomEndRadius };
  const fullFrame = [StyleSheet.absoluteFill, corners];
  useAnimatedReaction(
    () => attached(frame)
      ? !!((childFocused || (focus.value ?? reactFocused)) && !hideFocus)
      : null,
    highlighted => {
      if (highlighted !== null) {
        setNativeProps(frame, { ...(highlighted ? selectedMotion : idleMotion) });
        if (attached(idleRing)) setNativeProps(idleRing, { opacity: highlighted ? 0 : 1 });
        if (attached(selectedRing)) setNativeProps(selectedRing, { opacity: highlighted ? 1 : 0 });
      }
    },
  );
  const ring = (outline: Outline, ref: typeof idleRing, opacity: number) => (
    <View ref={ref} pointerEvents="none" importantForAccessibility="no"
      style={[fullFrame, outline, { opacity }]} />
  );
  return (
    <View {...props} ref={frame} style={[style, initial, sameOutline ? outlineOf(idle, style) : { outlineWidth: 0 },
      clipsArtwork && { overflow: 'visible' }]}>
      {clipsArtwork
        ? <View pointerEvents="box-none" style={[fullFrame, { overflow: 'hidden' }]}>{children}</View>
        : children}
      {!sameOutline && !!idle.outlineWidth && ring(outlineOf(idle, style), idleRing, initiallySelected ? 0 : 1)}
      {!sameOutline && !!selected.outlineWidth && ring(outlineOf(selected, style), selectedRing, initiallySelected ? 1 : 0)}
    </View>
  );
}

function attached(ref: AnimatedRef<ComponentRef<typeof View>>) {
  'worklet';
  // An animated ref is serialized as a shared shadow-node wrapper on the UI runtime.
  return (ref as unknown as { readonly value: unknown }).value != null;
}

function outlineOf(paint: Outline, base: Outline): Outline {
  return {
    outlineColor: paint.outlineColor ?? base.outlineColor, outlineOffset: paint.outlineOffset ?? base.outlineOffset,
    outlineStyle: paint.outlineStyle ?? base.outlineStyle, outlineWidth: paint.outlineWidth ?? base.outlineWidth,
  };
}

function AnimatedFocusPaintFrame({ paint, style, ...props }: FocusPaintFrameProps) {
  const { focus, idle, selected, reactFocused, childFocused, hideFocus } = paint;
  const visual = useAnimatedStyle(() => (childFocused || (focus.value ?? reactFocused)) && !hideFocus ? selected : idle);
  return <Animated.View {...props} style={[style, visual]} />;
}
