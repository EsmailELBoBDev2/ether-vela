// A destructive confirmation that works on every client: the system alert natively (touch and
// D-pad), and the page's own dialog on the web and in the desktop shells, where React Native's
// Alert does nothing.
import { Alert, Platform, View } from 'react-native';
import { msg } from '@vela/core';
import { Heading, Pill } from './controls';
import { Dialog } from './dialog';
import { useLook } from './look';

export function confirmAction(title: string, message: string, action: string): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || typeof window.confirm !== 'function') return Promise.resolve(false);
    return Promise.resolve(window.confirm(message ? `${title}\n\n${message}` : title));
  }
  return new Promise(resolve => Alert.alert(title, message || undefined, [
    { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
    { text: action, style: 'destructive', onPress: () => resolve(true) },
  ], { cancelable: true, onDismiss: () => resolve(false) }));
}

/** A confirmation drawn with the active skin, with the safe action preferred for remote focus. */
export function ConfirmDialog({ title, action, onCancel, onConfirm }: {
  title: string;
  action: string;
  onCancel(): void;
  onConfirm(): void;
}) {
  const look = useLook();
  return (
    <Dialog label={title} width={400} onClose={onCancel}>
      <Heading title={title} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: look.px(12) }}>
        <Pill label={msg('ui.cancel')} preferFocus onPress={onCancel} />
        <Pill label={action} onPress={onConfirm} />
      </View>
    </Dialog>
  );
}
