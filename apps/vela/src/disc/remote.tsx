import { msg, type DiscKey } from '@vela/core';
import { Pressable, StyleSheet, Text, View, type ViewStyle } from 'react-native';
import { DISC_REMOTE_PAD_SIZE, discRemotePosition, type DiscRemoteInsets } from './input';

type NavigationKey = 'up' | 'down' | 'left' | 'right' | 'ok';

const controls = [
  ['up', '↑', 1, 0],
  ['left', '←', 0, 1],
  ['ok', 'OK', 1, 1],
  ['right', '→', 2, 1],
  ['down', '↓', 1, 2],
] as const;

export function DiscTouchRemote({ pictureTop, insets, onKey, onBack }: {
  pictureTop: number;
  insets: DiscRemoteInsets;
  onKey(key: DiscKey): void;
  onBack(): void;
}) {
  const { pad, back } = discRemotePosition(pictureTop, insets);
  return (
    <View pointerEvents="box-none" style={StyleSheet.absoluteFill} testID="disc-touch-remote">
      <View style={[styles.pad, pad]} pointerEvents="box-none">
        {controls.map(([key, symbol, column, row]) => (
          <RemoteButton key={key} action={key} symbol={symbol}
            style={{ left: 4 + column * 48, top: 4 + row * 48 }} onPress={() => onKey(key)} />
        ))}
      </View>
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

function RemoteButton({ action, symbol, style, onPress }: {
  action: NavigationKey | 'back';
  symbol: string;
  style: ViewStyle | ViewStyle[];
  onPress(): void;
}) {
  const text = action === 'ok' ? styles.okLabel : action === 'back' ? styles.backLabel : styles.arrow;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={msg(labels[action])}
      testID={action === 'back' ? 'disc-exit' : `disc-remote-${action}`} onPress={onPress}
      style={({ pressed }) => [styles.button, action === 'ok' && styles.ok, style, pressed && styles.pressed]}>
      <Text style={[styles.label, text]}>{symbol}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  pad: { position: 'absolute', width: DISC_REMOTE_PAD_SIZE, height: DISC_REMOTE_PAD_SIZE },
  button: {
    position: 'absolute', width: 44, height: 44, borderRadius: 22,
    borderColor: '#fff4', borderWidth: 1, backgroundColor: '#171717ef',
    alignItems: 'center', justifyContent: 'center',
  },
  ok: { backgroundColor: '#eee' },
  back: { width: 'auto', minWidth: 66, paddingHorizontal: 14 },
  label: { color: '#fff', fontWeight: '600' },
  arrow: { fontSize: 22 },
  okLabel: { color: '#161616', fontSize: 14 },
  backLabel: { fontSize: 15 },
  pressed: { opacity: 0.55 },
});
