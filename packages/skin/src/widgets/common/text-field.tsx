// The skin's TextInput. On Apple TV (react-native-tvos #1180, new architecture) a controlled field
// that was edited in the full-screen keyboard keeps its value in state but draws its placeholder
// once the keyboard closes (and would reopen the keyboard empty). A newly made field draws its
// value, so on tvOS the field is made again whenever editing ends, and takes the focus back unless
// editing moved it on (Next on a username focuses the password).
import { forwardRef, useCallback, useEffect, useRef, useState, type ComponentRef, type Ref, type RefObject } from 'react';
import { msg } from '@vela/core';
import { Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type TextInputProps, type ViewStyle } from 'react-native';

import { useRevealKeyboardField, type KeyboardFieldBounds } from '../../keyboard-viewport';
import { useFocusStyles } from '../../focus';
import { guidedTvFocus, systemTvFocus, useOwnTvKeyboard } from '../../tv-focus';
import { FieldFrame } from './field-frame';
import { fieldKeyboardKind } from './field-keyboard';
import { TvKeyboard } from './tv-keyboard';

type Input = ComponentRef<typeof TextInput>;

const RemadeTextField = forwardRef(RemadeField);
// The field's own box shows its focus (the skin's field look); on the web the shared ring backs it up.
type FieldProps = TextInputProps & {
  /** The full field surface when the editable line occupies only part of it. */
  focusBounds?: RefObject<KeyboardFieldBounds | null>;
  /** The field's box style. On TV it is painted around the native editor. */
  frameStyle?: StyleProp<ViewStyle>;
  /** This screen supplies its own keyboard opener or is itself a keyboard editor. */
  keyboardManaged?: boolean;
};

export const TextField = forwardRef<Input, FieldProps>(function FocusField({ focusBounds, frameStyle, keyboardManaged, ...props }, ref) {
  useFocusStyles();
  const reveal = useRevealKeyboardField();
  const input = useRef<Input | null>(null);
  const frame = useRef<ComponentRef<typeof View>>(null);
  const [focused, setFocused] = useState(false);
  const ownKeyboard = useOwnTvKeyboard();
  const fallback = ownKeyboard && !keyboardManaged && props.editable !== false && !!props.onChangeText;
  // A native editor by itself may be skipped by the D-pad focus engine.
  const selectToEdit = !keyboardManaged && guidedTvFocus() && props.editable !== false && props.focusable !== false;
  const wrapped = fallback || selectToEdit;
  const [typing, setTyping] = useState(false);
  const opener = useRef<ComponentRef<typeof Pressable>>(null);
  const framed = Platform.isTV && !!frameStyle;
  const attach = useCallback((node: Input | null) => {
    input.current = node;
    if (typeof ref === 'function') ref(node);
    else if (ref) ref.current = node;
  }, [ref]);
  const NativeField = systemTvFocus() ? RemadeTextField : TextInput;
  const bounds = focusBounds ?? frame;
  const field = <NativeField {...props}
    focusable={fallback ? false : props.focusable}
    showSoftInputOnFocus={fallback ? false : props.showSoftInputOnFocus}
    accessible={fallback ? false : props.accessible}
    testID={fallback ? undefined : props.testID}
    onFocus={event => {
      if (framed) setFocused(true);
      props.onFocus?.(event);
      if (input.current) reveal?.(input.current, bounds.current);
    }}
    onBlur={framed ? event => { setFocused(false); props.onBlur?.(event); } : props.onBlur}
    onLayout={reveal ? event => { props.onLayout?.(event); if (input.current?.isFocused()) reveal(input.current, bounds.current); } : props.onLayout}
    disableFullscreenUI={props.disableFullscreenUI ?? true}
    submitBehavior={props.submitBehavior ?? (props.returnKeyType === 'next' ? 'submit' : undefined)}
    underlineColorAndroid={props.underlineColorAndroid ?? 'transparent'}
    style={[frameStyle && !framed && frameStyle, props.style,
      Platform.isTV && { backgroundColor: 'transparent', borderWidth: 0, borderRadius: 0 },
      (framed || wrapped) && { flex: 1, alignSelf: 'stretch', minWidth: 0, padding: 0 },
      wrapped && { width: '100%', height: '100%' }]} ref={attach} />;
  if (wrapped) {
    const label = props.accessibilityLabel ?? props.placeholder ?? msg('ui.velaSearchKeyboard');
    const { color, fontFamily, fontSize, fontWeight, ...box } = StyleSheet.flatten(props.style) ?? {};
    const painted = <Pressable ref={opener} focusable accessibilityRole="button" accessibilityLabel={label}
      testID={fallback ? props.testID : undefined} hasTVPreferredFocus={props.hasTVPreferredFocus}
      onPress={fallback ? () => setTyping(true) : () => input.current?.focus()}
      onFocus={event => { setFocused(true); props.onFocus?.(event as never); }}
      onBlur={event => { setFocused(false); props.onBlur?.(event as never); }}
      style={[box, !framed && focused && { outlineWidth: 2, outlineColor: '#fff', outlineStyle: 'solid' }]}>
      <View pointerEvents={fallback ? "none" : "auto"} style={{ flex: 1 }}>{field}</View>
    </Pressable>;
    return <>
      {framed ? <FieldFrame ref={frame} focused={focused} style={frameStyle}>{painted}</FieldFrame> : painted}
      {fallback && typing && <TvKeyboard kind={fieldKeyboardKind(props)} label={label} value={props.value ?? props.defaultValue ?? ''}
        onChangeText={value => props.onChangeText?.(props.maxLength == null ? value : value.slice(0, props.maxLength))}
        placeholder={props.placeholder} doneLabel={msg('ui.keyboardDone')} onDone={() => setTyping(false)} onClose={() => setTyping(false)}
        returnFocus={opener} testID={props.testID ? `${props.testID}-keyboard` : undefined} />}
    </>;
  }
  return framed ? <FieldFrame ref={frame} focused={focused} style={frameStyle}>{field}</FieldFrame> : field;
}) as unknown as typeof TextInput & React.ForwardRefExoticComponent<FieldProps & React.RefAttributes<Input>>;

function RemadeField(props: TextInputProps, forwarded: Ref<Input>) {
  const [made, setMade] = useState({ generation: 0, focus: false });
  const own = useRef<Input | null>(null);
  const ref = useCallback(
    (node: Input | null) => {
      own.current = node;
      if (typeof forwarded === 'function') forwarded(node);
      else if (forwarded) (forwarded as { current: Input | null }).current = node;
    },
    [forwarded],
  );
  // Keep the one-shot request through the native mount and first layout. Clearing it in the
  // mount effect can cancel focus restoration; holding it would pull focus back from other controls.
  useEffect(() => {
    if (!made.focus) return;
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => setMade(current => ({ ...current, focus: false })));
    });
    return () => cancelAnimationFrame(frame);
  }, [made.focus, made.generation]);
  const { onEndEditing, hasTVPreferredFocus } = props;
  return (
    <TextInput
      {...props}
      key={made.generation}
      ref={ref}
      hasTVPreferredFocus={made.focus || hasTVPreferredFocus}
      onEndEditing={event => {
        onEndEditing?.(event);
        const focused = TextInput.State.currentlyFocusedInput();
        const movedOn = focused != null && focused !== own.current;
        setMade(current => ({ generation: current.generation + 1, focus: !movedOn }));
      }}
    />
  );
}
