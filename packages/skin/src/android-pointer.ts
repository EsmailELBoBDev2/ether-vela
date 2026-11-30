import { useSyncExternalStore } from 'react';
import { DeviceEventEmitter, Platform } from 'react-native';

let mouse = false;
const listeners = new Set<() => void>();

if (Platform.OS === 'android' && !Platform.isTV) {
  DeviceEventEmitter.addListener('velaAndroidMouse', (next: boolean) => {
    if (mouse === next) return;
    mouse = next;
    for (const notify of listeners) notify();
  });
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => { listeners.delete(notify); };
}

const snapshot = () => mouse;

/** Has the viewer most recently used a mouse on native Android? */
export function useAndroidMouse(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
