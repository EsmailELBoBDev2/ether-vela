import { createContext, forwardRef, type ComponentProps, type ComponentRef } from 'react';
import { Pressable, View, type ViewStyle } from 'react-native';
import Animated, { useAnimatedStyle, useEvent, type SharedValue } from 'react-native-reanimated';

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

export function FocusPaintFrame({ paint, style, ...props }: ComponentProps<typeof View> & { paint: FocusPaint }) {
  const { focus, idle, selected, reactFocused, childFocused, hideFocus } = paint;
  const visual = useAnimatedStyle(() => (childFocused || (focus.value ?? reactFocused)) && !hideFocus ? selected : idle);
  return <Animated.View {...props} style={[style, visual]} />;
}
