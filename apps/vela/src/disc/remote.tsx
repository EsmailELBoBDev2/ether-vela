import { msg, type DiscKey } from '@vela/core';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { easing } from '@vela/skin/src/motion';
import { PLAYER_CHROME_TRANSITION_MS } from '@vela/skin/src/widgets/player/idle-visibility';
import { PLAYER_GLASS_EDGE, PLAYER_VIDEO_SCRIM } from '@vela/skin/src/widgets/player/palette';
import { DISC_REMOTE_PAD_SIZE, type discRemotePosition } from './input';

type NavigationKey = 'up' | 'down' | 'left' | 'right' | 'ok';

const controls = [
  ['up', '↑', 1, 0],
  ['left', '←', 0, 1],
  ['ok', 'OK', 1, 1],
  ['right', '→', 2, 1],
  ['down', '↓', 1, 2],
] as const;

export function DiscTouchRemote({ position, visible, onActivity, onKey, onBack }: {
  position: ReturnType<typeof discRemotePosition>;
  visible: boolean;
  onActivity(): void;
  onKey(key: DiscKey): void;
  onBack(): void;
}) {
  const { pad, back } = position;
  const still = useReducedMotion();
  const fade = {
    opacity: visible ? 1 : 0,
    transitionProperty: 'opacity',
    transitionDuration: still ? 0 : PLAYER_CHROME_TRANSITION_MS,
    transitionTimingFunction: easing('cubic-bezier(0.16, 1, 0.3, 1)'),
  } as ViewStyle;
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="disc-touch-remote">
      <Animated.View style={[styles.pad, pad, fade]} pointerEvents={visible ? 'box-none' : 'none'}
        accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}>
        {controls.map(([key, symbol, column, row]) => (
          <RemoteButton key={key} action={key} symbol={symbol}
            style={{ left: 4 + column * 48, top: 4 + row * 48 }} disabled={!visible} onPressIn={onActivity}
            onPress={() => { onActivity(); onKey(key); }} />
        ))}
      </Animated.View>
      <RemoteButton action="back" symbol={msg('ui.back')} style={[styles.back, back]} onPress={onBack} />
    </View>
  );
}

const labels: Record<NavigationKey | 'back', string> = {
  up: 'ui.discRemoteUp',
  down: 'ui.discRemoteDown',
  left: 'ui.discRemoteLeft',
  right: 'ui.discRemoteRight',
  ok: 'ui.discRemoteSelect',
  back: 'ui.discExit',
};

function RemoteButton({ action, symbol, style, onPress, onPressIn, disabled }: {
  action: NavigationKey | 'back';
  symbol: string;
  style: ViewStyle | ViewStyle[];
  disabled?: boolean;
  onPressIn?(): void;
  onPress(): void;
}) {
  const text = action === 'ok' ? styles.okLabel : action === 'back' ? styles.backLabel : styles.arrow;
  return (
    <Pressable disabled={disabled} focusable={!disabled} accessibilityRole="button" accessibilityLabel={msg(labels[action])}
      testID={action === 'back' ? 'disc-exit' : `disc-remote-${action}`} onPressIn={onPressIn} onPress={onPress}
      style={({ pressed }) => [styles.button, action === 'ok' && styles.ok, style, pressed && styles.pressed]}>
      <Text style={[styles.label, text]}>{symbol}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: { position: 'absolute', width: DISC_REMOTE_PAD_SIZE, height: DISC_REMOTE_PAD_SIZE },
  button: {
    position: 'absolute', width: 44, height: 44, borderRadius: 22,
    borderColor: PLAYER_GLASS_EDGE, borderWidth: 1, backgroundColor: PLAYER_VIDEO_SCRIM,
    alignItems: 'center', justifyContent: 'center',
  },
  ok: { borderColor: '#fff9' },
  back: { width: 'auto', minWidth: 66, paddingHorizontal: 14 },
  label: { color: '#fff', fontWeight: '600' },
  arrow: { fontSize: 22 },
  okLabel: { fontSize: 14 },
  backLabel: { fontSize: 15 },
  pressed: { opacity: 0.55 },
});
