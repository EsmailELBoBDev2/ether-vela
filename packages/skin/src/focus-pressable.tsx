import { createContext, forwardRef, useCallback, useSyncExternalStore, type ComponentProps, type ComponentRef, type ComponentType } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';
import Animated, { makeMutable, setNativeProps, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useEvent, type AnimatedRef, type SharedValue } from 'react-native-reanimated';
import { liteRender } from './device-tier';
import { focusMotionChanges, outlineOpacity, paintsFocus } from './focus-paint-state';
import { GROUP_FOCUS, type groupLookStore } from './group-look';
import { isFocusVisible } from './focus-visible';
import { supportsImperativeNativeProps, type NativeFocusOutlineProps } from './tv-focus';

type PressProps = ComponentProps<typeof Pressable>;
type PressRef = ComponentRef<typeof Pressable>;
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface GroupPaintState {
  focus: FocusPaintSignal;
  hover: boolean;
  childFocused?: boolean;
  hideFocus?: boolean;
  nativeOutline?: NativeOutline;
}

type NativeOutline = {
  Outline: ComponentType<NativeFocusOutlineProps>;
  group: ReturnType<typeof groupLookStore>;
};

export interface FocusPaintSignal {
  native: SharedValue<boolean | null>;
  fallback: SharedValue<boolean>;
}

export function focusPaintSignal(): FocusPaintSignal {
  return { native: makeMutable<boolean | null>(null), fallback: makeMutable(false) };
}

export const GroupFocusPaint = createContext<GroupPaintState | null>(null);

const WorkletPressable = forwardRef<PressRef, PressProps & { paint: FocusPaintSignal }>(
  function WorkletPressable({ paint, onFocus, onBlur, ...props }, ref) {
    const { native } = paint;
    const focusEvent = useEvent(event => {
      'worklet';
      native.value = event.eventName === 'onFocus';
    }, ['onFocus', 'onBlur']);
    return <AnimatedPressable {...props} ref={ref} onFocus={focusEvent as never}
      onFocusCapture={event => {
        paint.fallback.value = isFocusVisible(event.currentTarget);
        onFocus?.(event);
      }}
      onBlurCapture={event => {
        paint.fallback.value = false;
        onBlur?.(event);
      }} />;
  },
);

export const FocusPressable = forwardRef<PressRef, PressProps & { paint?: FocusPaintSignal | null }>(
  function FocusPressable({ paint, ...props }, ref) {
    return paint ? <WorkletPressable {...props} paint={paint} ref={ref} /> : <Pressable {...props} ref={ref} />;
  },
);

type Outline = Pick<ViewStyle, 'outlineColor' | 'outlineOffset' | 'outlineStyle' | 'outlineWidth'>;
export type PaintStyle = Outline & Pick<ViewStyle, 'boxShadow' | 'opacity' | 'transform'>;

export interface FocusPaint {
  focus: FocusPaintSignal;
  idle: PaintStyle;
  selected: PaintStyle;
  reactFocused?: boolean;
  childFocused?: boolean;
  hideFocus?: boolean;
  nativeOutline?: NativeOutline;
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
  // An outline-only focus change needs no new frame transform or opacity.
  const movingFocus = focusMotionChanges(idleMotion, selectedMotion) ? focus : undefined;
  useAnimatedReaction(
    () => attached(frame)
      ? !!movingFocus && paintsFocus(movingFocus.native.value, movingFocus.fallback.value || reactFocused, childFocused, hideFocus)
      : null,
    (highlighted, previous) => {
      if (highlighted !== null && (movingFocus || highlighted !== previous)) {
        setNativeProps(frame, { ...(highlighted ? selectedMotion : idleMotion) });
      }
    },
  );
  return (
    <View {...props} ref={frame} style={[style, initial, sameOutline ? outlineOf(idle, style) : { outlineWidth: 0 },
      clipsArtwork && { overflow: 'visible' }]}>
      {clipsArtwork
        ? <View pointerEvents="box-none" style={[fullFrame, { overflow: 'hidden' }]}>{children}</View>
        : children}
      {!sameOutline && !!idle.outlineWidth && <FocusOutline style={[fullFrame, outlineOf(idle, style)]} paint={paint} selected={false} />}
      {!sameOutline && !!selected.outlineWidth && <FocusOutline style={[fullFrame, outlineOf(selected, style)]} paint={paint} selected />}
    </View>
  );
}

/** Bind opacity to the ring itself so an outline mounted after focus receives the current paint. */
type FocusOutlineProps = { style: ComponentProps<typeof View>['style']; paint: FocusPaint; selected: boolean };

function FocusOutline(props: FocusOutlineProps) {
  const { nativeOutline } = props.paint;
  return nativeOutline
    ? <HostFocusOutline {...props} {...nativeOutline} />
    : <AnimatedFocusOutline {...props} />;
}

function HostFocusOutline({ style, paint, selected, Outline, group }: FocusOutlineProps & NativeOutline) {
  const subscribe = useCallback((notify: () => void) => group.subscribe(GROUP_FOCUS, notify), [group]);
  const snapshot = useCallback(() => group.snapshot(GROUP_FOCUS).focus, [group]);
  const focused = useSyncExternalStore(subscribe, snapshot, snapshot);
  const { opacity, native } = outlineOpacity(true, selected, focused, paint.childFocused, paint.hideFocus);
  return native && <Outline style={style} opacity={opacity} native={native} />;
}

function AnimatedFocusOutline({ style, paint, selected }: FocusOutlineProps) {
  const { focus, reactFocused, childFocused, hideFocus } = paint;
  const opacity = useAnimatedStyle(() => outlineOpacity(false, selected,
    focus.native.value ?? (focus.fallback.value || !!reactFocused), childFocused, hideFocus));
  return <Animated.View pointerEvents="none" importantForAccessibility="no" style={[style, opacity]} />;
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
  const visual = useAnimatedStyle(() => paintsFocus(focus.native.value, focus.fallback.value || reactFocused, childFocused, hideFocus) ? selected : idle);
  return <Animated.View {...props} style={[style, visual]} />;
}
