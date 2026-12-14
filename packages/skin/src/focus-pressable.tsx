import { createContext, forwardRef, type ComponentProps, type ComponentRef } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import Animated, { setNativeProps, useAnimatedReaction, useAnimatedRef, useAnimatedStyle, useEvent, type SharedValue } from 'react-native-reanimated';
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

export type PaintStyle = Pick<ViewStyle, 'boxShadow' | 'opacity' | 'outlineColor' | 'outlineStyle' | 'outlineWidth' | 'transform'>;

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
  return liteRender() && supportsImperativeNativeProps() && !idle.boxShadow?.length && !selected.boxShadow?.length
    ? <StaticFocusPaintFrame {...props} />
    : <AnimatedFocusPaintFrame {...props} />;
}

/** Lite focus switches between two static styles. A plain view avoids the animation registry's
 * settled-style React commit on each D-pad move. */
function StaticFocusPaintFrame({ paint, style, ...props }: FocusPaintFrameProps) {
  const ref = useAnimatedRef<ComponentRef<typeof View>>();
  const { focus, idle, selected, reactFocused, childFocused, hideFocus } = paint;
  useAnimatedReaction(
    () => (ref as unknown as { readonly value: unknown }).value
      ? !!((childFocused || (focus.value ?? reactFocused)) && !hideFocus)
      : null,
    highlighted => {
      if (highlighted !== null) {
        const { transform, opacity, outlineColor, outlineStyle, outlineWidth } = highlighted ? selected : idle;
        setNativeProps(ref, { transform, opacity, outlineColor, outlineStyle, outlineWidth });
      }
    },
  );
  return <View {...props} ref={ref} style={[style, (childFocused || reactFocused) && !hideFocus ? selected : idle]} />;
}

function AnimatedFocusPaintFrame({ paint, style, ...props }: FocusPaintFrameProps) {
  const { focus, idle, selected, reactFocused, childFocused, hideFocus } = paint;
  const visual = useAnimatedStyle(() => (childFocused || (focus.value ?? reactFocused)) && !hideFocus ? selected : idle);
  return <Animated.View {...props} style={[style, visual]} />;
}
