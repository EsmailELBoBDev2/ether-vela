import { guidedTvFocus } from '../tv-focus';
// The toast stack (docs/plugin-screens.md: Surfaces, toast): alerts pushed on the live stream
// (`event: alert`), drawn in the focused page's alert layer below its menus, or in the
// focused player's chrome. At most three stand, oldest first. A newer alert for the same
// event replaces the older one. Each toast expires after its TTL, held while hovered or
// focused. TV toasts stay outside the focus order. Play/Pause can take the newest visible
// Watch (or Add to multiview in the player) while the alert layer owns the key.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AppState, Platform, StyleSheet, Text, View } from 'react-native';
import Animated, { FadeInRight, FadeOutRight, LinearTransition } from 'react-native-reanimated';
import type { AlertFrame, SurfaceContribution } from '@vela/protocol/screen';
import { useVela, useVelaState } from '@vela/core/react';
import { useHost } from '../host';
import { useLaunchSettled } from '../launch-signal';
import { pressed, useRemote } from '../widgets/player/remote';
import type { PlayerLook } from '../widgets/player/look';
import { toastBox, toastContext, toastRemaining, toastSeconds, toastStack, toastSurface } from './model';
import { SurfaceView, useSurfaceApp } from './view';

// Which host draws

let players = 0;
const listeners = new Set<() => void>();
const emit = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** A player's toaster stands while it is mounted; the app's steps aside. */
function usePlayerToaster(active: boolean): void {
  useLayoutEffect(() => {
    if (!active) return;
    players++;
    emit();
    return () => { players--; emit(); };
  }, [active]);
}

function useAppToasterStands(): boolean {
  return useSyncExternalStore(subscribe, () => players === 0, () => players === 0);
}

let toastKey: (() => boolean) | null = null;

/** The standing toaster's action for the remote's play/pause key, while it has one to offer. */
function claimToastKey(handler: (() => boolean) | null): () => void {
  toastKey = handler;
  return () => { if (toastKey === handler) toastKey = null; };
}

/** A play/pause press: a standing toast's Watch takes it (answers true), else it is the player's. */
export function takeToastKey(): boolean {
  return toastKey?.() ?? false;
}

/** Followed only in the foreground: a backgrounded app keeps no stream open for alerts. */
function useForeground(): boolean {
  const [foreground, setForeground] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state !== 'background'));
    return () => subscription.remove();
  }, []);
  return foreground;
}

/** Follow alerts at the app frame so navigating between layers keeps the same stream. */
export function SurfaceAlertFeed() {
  const vela = useVela();
  const signedIn = useVelaState(state => state.auth.phase === 'signed-in');
  const foreground = useForeground();
  useEffect(() => {
    if (foreground && signedIn) return vela.screens.followAlerts();
  }, [vela, foreground, signedIn]);
  return null;
}

interface Placement {
  look: PlayerLook;
  /** Distance from the top of the area the toasts are drawn in. */
  top: number;
  /** Distance from the right edge (the look's gutter by default). */
  right?: number;
  /** The channel playing under the toasts (its games need no Watch; over it, Add to multiview). */
  playingChannelId?: string;
  /** Where the standing toasts are drawn, or null while none stands, for what must stay clear of them. */
  onBounds?(bounds: { left: number; top: number; right: number; bottom: number } | null): void;
}

/** The toasts over the player: they stand in for the app's while it is open. */
export function PlayerToasts({ active, ...props }: Placement & { active: boolean; keysBlocked: boolean }) {
  usePlayerToaster(active);
  const foreground = useForeground();
  return active && foreground ? <Stack {...props} inPlayer /> : null;
}

/** Alerts in the active page's layer. */
export function AppToasts({ deferred = false, keysBlocked = false, ...props }: Placement & { deferred?: boolean; keysBlocked?: boolean }) {
  const stands = useAppToasterStands();
  const foreground = useForeground();
  useRemote(event => {
    if (stands && foreground && !deferred && !keysBlocked && event.eventType === 'playPause' && pressed(event)) takeToastKey();
  });
  return stands && foreground ? <Stack {...props} deferred={deferred} keysBlocked={keysBlocked} /> : null;
}

const NO_SURFACES: SurfaceContribution[] = [];
/** Room around a toast's box for its shadow. */
const SHADE = 24;
const primaryChannel = (value: unknown): string => {
  const watch = (value as { watch?: { primary?: { channelId?: unknown } } } | undefined)?.watch;
  return typeof watch?.primary?.channelId === 'string' ? watch.primary.channelId : '';
};

function Stack({ look, top, right, playingChannelId, onBounds, inPlayer = false, deferred = false, keysBlocked = false }: Placement & { inPlayer?: boolean; deferred?: boolean; keysBlocked?: boolean }) {
  const vela = useVela();
  const host = useHost();
  const app = useSurfaceApp();
  const alerts = useVelaState(state => state.screens.alerts);
  const launchSettled = useLaunchSettled();
  const surfaces = useVelaState(state => state.home.value?.surfaces ?? NO_SURFACES);
  const { shown, superseded } = useMemo(() => toastStack(alerts), [alerts]);
  useEffect(() => { for (const alert of superseded) vela.screens.dismissAlert(alert.id); }, [vela, superseded]);

  // The remote's play/pause key: the newest toast whose game a channel carries (not the one playing).
  const keyed = deferred || keysBlocked || !launchSettled || top >= host.viewport.height ? undefined : [...shown].reverse().find(alert => {
    const channel = alert.ref ? primaryChannel(vela.screens.records.get(alert.ref)?.value) : '';
    return !!channel && channel !== playingChannelId;
  });
  const latest = useRef({ keyed, app, playingChannelId, inPlayer });
  latest.current = { keyed, app, playingChannelId, inPlayer };
  useLayoutEffect(() => {
    if (!keyed) return;
    const release = claimToastKey(() => {
      const { keyed: alert, app: actions, playingChannelId: playing, inPlayer: over } = latest.current;
      const channel = alert?.ref ? primaryChannel(vela.screens.records.get(alert.ref)?.value) : '';
      if (!alert || !channel || !actions || AppState.currentState === 'background') return false;
      vela.screens.dismissAlert(alert.id);
      if (over && playing && actions.actions.multiview) actions.actions.multiview(channel);
      else actions.actions.watch?.({ event: alert.ref ?? '', channel });
      return true;
    });
    // A player holding the system's media controls hears the button there: it comes back here.
    const native = app?.claimPlayPause?.(() => { takeToastKey(); });
    return () => { native?.(); release(); };
  }, [keyed?.id, app, vela]);

  const standing = !deferred && shown.length > 0;
  const bounds = useRef(onBounds);
  bounds.current = onBounds;
  useLayoutEffect(() => {
    if (standing) return;
    bounds.current?.(null);
  }, [standing]);
  useEffect(() => () => bounds.current?.(null), []);

  if (!standing) return null;
  const box = toastBox(look.size, look.small, host.viewport.width, look.gutter);
  return (
    <View pointerEvents="box-none" testID="live-alerts"
      onLayout={onBounds ? event => {
        const { x, y, width, height } = event.nativeEvent.layout;
        onBounds({ left: x, top: y, right: x + width, bottom: y + height });
      } : undefined}
      nativeID={guidedTvFocus() && !inPlayer && keyed && app ? 'vela-alert-transport' : undefined}
      style={[styles.alertLayer, { top, right: right ?? look.gutter, width: box.width, gap: look.size(10) }]}>
      {shown.map(alert => (
        <Animated.View key={alert.id}
          entering={look.still ? undefined : FadeInRight.duration(420)}
          exiting={look.still ? undefined : FadeOutRight.duration(240)}
          layout={look.still ? undefined : LinearTransition.duration(320)}>
          <Toast alert={alert} surface={toastSurface(alert, surfaces)} look={look} maxHeight={box.maxHeight} playingChannelId={playingChannelId}
            onDismiss={() => vela.screens.dismissAlert(alert.id)} />
        </Animated.View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // Place alerts in the page (or player) that owns them. The stack's children share its
  // paint order regardless of their document styles. Menus, popovers and dialogs paint above it.
  alertLayer: { position: 'absolute', zIndex: 0 },
});

// A screen handoff preserves the time already spent displaying an alert.
const toastTimes = new WeakMap<AlertFrame, { remaining: number }>();

function Toast({ alert, surface, look, maxHeight, playingChannelId, onDismiss }: {
  alert: AlertFrame; surface: SurfaceContribution | undefined; look: PlayerLook; maxHeight: number; playingChannelId?: string; onDismiss(): void;
}) {
  const host = useHost();
  const [pointer, setPointer] = useState(false);
  const [focus, setFocus] = useState(false);
  const held = pointer || focus;
  // Its time runs while nobody is on it, and resumes where it stopped.
  const total = toastSeconds(surface?.ttl) * 1000;
  useLayoutEffect(() => {
    if (held) return;
    let time = toastTimes.get(alert);
    if (!time) {
      time = { remaining: total };
      toastTimes.set(alert, time);
    }
    const started = Date.now();
    const timer = setTimeout(onDismiss, time.remaining);
    return () => {
      clearTimeout(timer);
      time.remaining = toastRemaining(time.remaining, Date.now() - started);
    };
  }, [alert, held, total]);
  const context = useMemo(() => toastContext(alert, playingChannelId), [alert, playingChannelId]);
  const shade = look.size(SHADE);
  return (
    <View
      accessibilityLiveRegion="polite"
      onPointerEnter={() => setPointer(true)}
      onPointerLeave={() => setPointer(false)}
      // Focus inside the toast (its Watch, its Dismiss) holds it.
      onFocus={() => setFocus(true)}
      onBlur={() => setFocus(false)}
      // Clipped to its box, with room beside it for its shadow.
      style={{ margin: -shade, padding: shade, maxHeight: maxHeight + shade * 2, overflow: 'hidden' }}
    >
      {surface ? <SurfaceView surface={surface} context={context} host={host} overPicture dismiss={onDismiss} unfocusable={Platform.isTV} /> : <Plain alert={alert} look={look} />}
    </View>
  );
}

/** An alert whose plugin contributes no toast: its title and body. */
function Plain({ alert, look }: { alert: AlertFrame; look: PlayerLook }) {
  return (
    <View testID="live-alert" accessibilityRole="alert" style={{ borderRadius: Math.min(look.radiusPanel, look.size(16)), backgroundColor: look.popover,
      borderWidth: 1, borderColor: look.glassEdge, paddingVertical: look.size(12), paddingHorizontal: look.size(14), gap: look.size(4) }}>
      <Text numberOfLines={1} style={look.text(13, 800, look.ink)}>{alert.title}</Text>
      {alert.body ? <Text numberOfLines={2} style={look.text(14, 500, look.inkSecondary)}>{alert.body}</Text> : null}
    </View>
  );
}
