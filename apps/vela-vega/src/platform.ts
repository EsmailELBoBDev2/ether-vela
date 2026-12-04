import { getRandomValues } from 'expo-crypto';
import { Dimensions } from 'react-native';
import type { VelaPlatform } from '@vela/core';
import { VelaPlayer } from '@vela/player';
import { setTvHostFacts } from '@vela/skin/src/tv-focus';
import { config } from './config';
import { secrets } from './storage';

// Vega OS drives D-pad focus in app code and uses Vela's built-in TV keyboard.
setTvHostFacts({
  tvFocus: 'guided', tvKeyboard: true, staticDocumentMotion: true, imperativeNativeProps: false,
});

if (!globalThis.crypto?.getRandomValues) {
  Object.defineProperty(globalThis, 'crypto', { value: { ...globalThis.crypto, getRandomValues }, configurable: true });
}

export function aboutApp() {
  return { version: config.appVersion, build: String(config.buildNumber), platform: 'Vega OS' };
}

export function screenArtWidth() {
  const { width, height, scale } = Dimensions.get('screen');
  return Math.min(3840, Math.ceil(Math.max(width, height, 960) * Math.min(2, scale)));
}

export function platform(): VelaPlatform {
  VelaPlayer.setBrokerOrigin(config.server);
  return {
    // Release builds omit etherOrigin so Vela runs standalone via Connect; lab builds may pin one.
    etherOrigin: config.server || undefined,
    secrets,
    device: { name: 'Fire TV Stick 4K Select', platform: 'vega' },
    appVersion: config.appVersion,
    media: VelaPlayer.capabilities(),
    artWidth: screenArtWidth(),
  };
}

export function listenWebHandoff() { return () => {}; }

export const rootBackLeavesApp = true;
export const hasPlayerPointer = () => false;
export const discInputCapabilities = () => ({ pointer: false, touch: false });
