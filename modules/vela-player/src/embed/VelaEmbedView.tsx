// VelaEmbedView on iPhone, iPad and Android phones and tablets: a native web view (WKWebView, Android's
// WebView) that loads the host page under its own origin and only lets the player URL load inside it.
// TVs never embed, so the native view is not looked up there.
import { requireNativeViewManager } from 'expo-modules-core';
import { createElement, type ComponentType } from 'react';
import { Platform, View } from 'react-native';
import type { LayoutChangeEvent, NativeSyntheticEvent, StyleProp, ViewStyle } from 'react-native';
import type { VelaEmbedViewProps } from './types';

export type { VelaEmbedViewProps } from './types';

interface NativeProps {
  page: string;
  pageOrigin: string;
  frameUrl: string;
  interactiveUrl?: string;
  command?: string;
  layoutKey?: string;
  layoutMessage?: string;
  companionBundle?: string;
  remoteOnly?: boolean;
  inputActive?: boolean;
  suspended?: boolean;
  bridgeScript?: string;
  onMenuRequest?(): void;
  onEmbedMessage(event: NativeSyntheticEvent<{ data: string }>): void;
  onEmbedFailure(event: NativeSyntheticEvent<{ reason: string }>): void;
  onLayout?(event: LayoutChangeEvent): void;
  accessibilityLabel?: string;
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

/** Phones and tablets embed; TVs (tvOS has no web view) never do. */
export function canEmbed(): boolean {
  return !Platform.isTV && (Platform.OS === 'ios' || Platform.OS === 'android');
}

/** Whether this native device has a WebView for a interactive. */
export function canLaunchPluginApp(): boolean {
  return Platform.OS === 'android' || (Platform.OS === 'ios' && !Platform.isTV);
}
export function canListenForCompanions(): boolean { return canLaunchPluginApp(); }

let native: ComponentType<NativeProps> | null = null;
function nativeView(): ComponentType<NativeProps> {
  native ??= requireNativeViewManager<NativeProps>('VelaEmbed');
  return native;
}

/** The player's origin and path: the only frame the host page may load. */
function frameOf(playerUrl: string): string {
  const url = new URL(playerUrl);
  return `${url.origin}${url.pathname}`;
}

// Injected by the app into its dedicated top-level WebView. The player itself uses only postMessage.
const bridgeScript = `(() => {
  const outgoing = new Set(['hello', 'ready', 'startRequired', 'startupProgress', 'notice', 'ack', 'error', 'quit',
    'controllerReserved', 'controllerJoined', 'controllerLeft']);
  window.addEventListener('message', event => {
    if (event.source !== window || typeof event.data !== 'string') return;
    let message;
    try { message = JSON.parse(event.data); } catch { return; }
    if (message?.protocol !== 'ether.clientLaunch' || message.version !== 1 || !outgoing.has(message.type)) return;
    if (window.VelaEmbed) window.VelaEmbed.postMessage(event.data);
    else window.webkit?.messageHandlers?.velaEmbed?.postMessage(event.data);
  });
})();`;

export function VelaEmbedView({ playerUrl, page, pageOrigin, interactive, command, layout, companionBundle, inputActive, suspended, onMenuRequest, onMessage, onFailure, onLayout, accessibilityLabel, testID, style }: VelaEmbedViewProps) {
  if (!(interactive ? canLaunchPluginApp() : canEmbed())) return <View style={style} testID={testID} />;
  return createElement(nativeView(), {
    page,
    pageOrigin,
    frameUrl: frameOf(playerUrl),
    interactiveUrl: interactive ? playerUrl : undefined,
    command,
    layoutKey: layout?.key,
    layoutMessage: layout?.message,
    companionBundle,
    inputActive,
    suspended,
    bridgeScript: interactive ? bridgeScript : undefined,
    onMenuRequest,
    remoteOnly: interactive && Platform.isTV,
    onEmbedMessage: event => onMessage(event.nativeEvent.data),
    onEmbedFailure: event => onFailure(event.nativeEvent.reason),
    onLayout,
    accessibilityLabel,
    testID,
    style,
  });
}
