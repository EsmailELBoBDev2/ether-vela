// Shortcuts. On a keyboard: Space or K plays and pauses, J/L and the side arrows step by the viewer’s chosen intervals, the vertical arrows set the volume, M mutes, I shows the info card, F goes
// fullscreen, Escape closes a menu. On a TV remote: play/pause always toggles (Android's
// separate play, pause, rewind and fast-forward keys do what they say), Back (Menu on tvOS)
// closes an open menu; directional input wakes hidden controls and otherwise belongs to focus.
// On Android TV a press on the hidden chrome's picture also plays, pauses or steps (remote-actions.ts).
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Platform } from 'react-native';
import { isTvFormFactor, type FocusMove } from '../../tv-focus';
import { holdBack } from '../../menu-key';
import { directionTargetEligible, isDirection } from '../../web-direction';
import { fromViewer, useRemote } from './remote';
import { INFO_ROW_DESTINATION } from './info-access';
import { playerRemotePress, remotePress } from './remote-actions';
import type { PlayerBackAction } from './back-action';
import { focusPlayerButton } from './button';
import { STATS_CLOSE } from './stats-overlay';
import { chromeKeyAction, keyboardControl } from './key-target';

export interface Shortcuts {
  active?: boolean;
  /** The chrome stands (a hidden chrome's first press only wakes it). */
  visible: boolean;
  activity?(): void;
  /** Wake keyboard chrome. */
  wakeOnKey(): void;
  /** Show the chrome; a hidden chrome comes up with focus on the play toggle, or on the timeline. */
  wake(focus?: 'toggle' | 'timeline'): void;
  /** A menu or the chapter strip is open: arrows belong to it. */
  menuOpen: boolean;
  togglePlay(): void;
  play(): void;
  pause(): void;
  stop?(): void;
  seekBack: number;
  seekForward: number;
  seekBy(seconds: number): void;
  volumeBy(delta: number): void;
  toggleMute(): void;
  toggleInfo(): void;
  enterRowInfo?(move: FocusMove): boolean;
  fullscreen(): void;
  closeMenu(): void;
  close(): void;
  backAction: PlayerBackAction;
  closeInfo(): void;
  infoOpen?: boolean;
  /** Pinned performance stats are on screen: Escape and Back unpin them before leaving. */
  statsShown?: boolean;
  rowControls?: ReadonlySet<string>;
  unpinStats?(): void;
  hideControls(): void;
  /** Live watch takes its own keys first (up and down dial channels); answers whether it took one. */
  liveKey?(key: string): boolean;
  /** A live channel with a rewind window: the side presses step through it as on a film. */
  liveSteps?: boolean;
  /** A standing alert toast takes play/pause for its Watch; answers whether it took the press. */
  alertKey?(): boolean;
}

function typing(target: EventTarget | null): boolean {
  const element = target as { tagName?: string; isContentEditable?: boolean } | null;
  return !!element && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA' || !!element.isContentEditable);
}

export function useShortcuts(shortcuts: Shortcuts): void {
  const latest = useRef(shortcuts);
  latest.current = shortcuts;

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const wakingKeys = new Set<string>();
    let pointerButton: Element | null = null;
    const onPointerDown = (event: PointerEvent) => {
      pointerButton = (event.target as Element | null)?.closest?.('button, [role="button"]') ?? null;
    };
    const onFocusOut = (event: FocusEvent) => {
      if (event.target === pointerButton) pointerButton = null;
    };
    let entryFrame = 0;
    const stopEntry = () => cancelAnimationFrame(entryFrame);
    const enterControls = () => {
      stopEntry();
      let frames = 0;
      const focus = () => {
        if (latest.current.active === false || latest.current.menuOpen || latest.current.infoOpen) return;
        if (latest.current.visible && (focusPlayerButton('player-toggle') || focusPlayerButton('player-close'))) return;
        if (++frames < 12) entryFrame = requestAnimationFrame(focus);
      };
      entryFrame = requestAnimationFrame(focus);
    };
    // Capture before focused controls can handle or stop propagation of Enter and Space.
    const onKeyCapture = (event: KeyboardEvent) => {
      const s = latest.current;
      if (s.active === false || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (s.infoOpen) {
        if (event.key.toLowerCase() === 'i') {
          event.preventDefault();
          event.stopImmediatePropagation();
          if (!event.repeat) s.closeInfo();
        }
        return;
      }
      if (event.key === 'Escape' && s.statsShown && s.unpinStats) {
        event.preventDefault();
        event.stopImmediatePropagation();
        if (!event.repeat && !s.liveKey?.('Escape')) s.unpinStats();
        return;
      }
      const key = event.code || event.key;
      const action = chromeKeyAction(event, s.visible);
      if (action) s.wakeOnKey();
      const focus = document.activeElement;
      const enter = isTvFormFactor() && !s.menuOpen && !event.shiftKey && (isDirection(event.key) || event.key === 'Enter')
        && (!s.visible || !(focus instanceof HTMLElement && focus.closest('[data-vela-direction-scope]') && directionTargetEligible(focus)));
      if (enter && !event.repeat) enterControls();
      if (enter || action === 'wake-and-consume' || (event.repeat && wakingKeys.has(key))) {
        wakingKeys.add(key);
        event.preventDefault();
        event.stopImmediatePropagation();
        return;
      }
      if (event.key === 'Tab') pointerButton = null;
      if (event.key !== ' ' || s.menuOpen) return;
      // A pointer-focused button can become :focus-visible on the Space keydown.
      // Claim page Space before Pressable can intercept it on the focused button.
      if (keyboardControl(event.target, pointerButton)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      s.activity?.();
      s.togglePlay();
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (!wakingKeys.delete(event.code || event.key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const onBlur = () => {
      wakingKeys.clear();
      pointerButton = null;
    };
    const onKey = (event: KeyboardEvent) => {
      const s = latest.current;
      if (s.active === false || event.defaultPrevented || event.isComposing || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return;
      if (s.infoOpen) return;
      s.activity?.();
      if (event.key === 'Escape' && s.menuOpen) {
        event.preventDefault();
        event.stopImmediatePropagation();
        s.closeMenu();
        return;
      }
      if (event.key === 'Escape' && isTvFormFactor() && s.backAction === 'exit') {
        event.preventDefault();
        s.close();
        return;
      }
      // A web TV links the picture and transport row to the X. Stop at the top so a
      // repeated Up cannot change volume or tune another channel. Other controls keep their keys.
      if (s.visible && s.statsShown && !event.shiftKey && isTvFormFactor()) {
        const active = document.activeElement;
        const id = active?.getAttribute('data-testid');
        const fromBelow = active === document.body || (id && s.rowControls?.has(id));
        if ((event.key === 'ArrowUp' && (id === STATS_CLOSE || (fromBelow && focusPlayerButton(STATS_CLOSE))))
          || (event.key === 'ArrowDown' && id === STATS_CLOSE && focusPlayerButton('player-toggle'))) {
          event.preventDefault();
          return;
        }
      }
      if (event.key === 'ArrowDown' && !event.shiftKey && s.visible && !s.menuOpen && isTvFormFactor()) {
        const button = document.activeElement;
        const id = button?.getAttribute('data-testid');
        if (button === event.target && id && s.enterRowInfo?.({ direction: 'down', from: id, to: INFO_ROW_DESTINATION })) {
          event.preventDefault();
          return;
        }
      }
      // On a TV the D-pad moves between controls. Left/Right on the timeline still seek.
      if (isTvFormFactor() && isDirection(event.key) && !event.shiftKey) {
        const active = document.activeElement?.getAttribute('data-testid');
        if (event.key === 'ArrowUp' && active === 'player-toggle' && s.visible && !s.menuOpen) {
          event.preventDefault();
          return;
        }
        const scrub = active === 'player-scrub';
        if (!scrub || event.key === 'ArrowUp' || event.key === 'ArrowDown') return;
      }
      if (!s.menuOpen && s.liveKey?.(event.key)) {
        event.preventDefault();
        return;
      }
      if (event.key === 'Escape') return;
      const arrows = event.key.startsWith('Arrow');
      if (arrows && s.menuOpen) return;
      const act = (run: () => void) => {
        event.preventDefault();
        run();
      };
      // Seeking is a page shortcut, including after a pointer scrub. Release the
      // timeline's retained pointer focus before the browser switches to keyboard
      // focus-visible; Tab can deliberately return to it. Native TV focus is separate.
      const seek = (seconds: number) => {
        const timeline = document.activeElement as HTMLElement | null;
        if (!(isTvFormFactor() && isDirection(event.key)) && timeline?.getAttribute('data-testid') === 'player-scrub') timeline.blur();
        s.seekBy(seconds);
      };
      switch (event.key) {
        case 'MediaPlay':
          act(s.play);
          return;
        case 'MediaPause':
          act(s.pause);
          return;
        case 'MediaStop':
          act(s.stop ?? s.pause);
          return;
        case 'MediaFastForward':
          act(() => seek(s.seekForward));
          return;
        case 'MediaRewind':
          act(() => seek(-s.seekBack));
          return;
        case 'MediaPlayPause':
          act(() => { if (!s.alertKey?.()) s.togglePlay(); });
          return;
        case ' ':
          if (!keyboardControl(event.target)) act(s.togglePlay);
          return;
        case 'k':
        case 'K':
          act(s.togglePlay);
          return;
        case 'ArrowLeft':
        case 'j':
        case 'J':
          act(() => seek(-s.seekBack));
          return;
        case 'ArrowRight':
        case 'l':
        case 'L':
          act(() => seek(s.seekForward));
          return;
        case 'ArrowUp':
          act(() => s.volumeBy(0.05));
          return;
        case 'ArrowDown':
          act(() => s.volumeBy(-0.05));
          return;
        case 'm':
        case 'M':
          act(s.toggleMute);
          return;
        case 'i':
        case 'I':
          if (!event.repeat) act(s.toggleInfo);
          return;
        case 'f':
        case 'F':
          act(s.fullscreen);
          return;
      }
    };
    window.addEventListener('keydown', onKeyCapture, true);
    window.addEventListener('keyup', onKeyUp, true);
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('focusout', onFocusOut, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pointerdown', stopEntry, true);
    document.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKeyCapture, true);
      window.removeEventListener('keyup', onKeyUp, true);
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('focusout', onFocusOut, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pointerdown', stopEntry, true);
      stopEntry();
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  // The native menu dialog handles its own Back once presented. Hold it at the
  // route too, including while the chrome is still positioning that dialog.
  const holdsBack = shortcuts.backAction !== 'exit';
  useLayoutEffect(() => {
    if (!holdsBack) return;
    return holdBack(() => {
      const s = latest.current;
      s.activity?.();
      switch (s.backAction) {
        case 'menu': s.closeMenu(); return true;
        case 'info': s.closeInfo(); return true;
        case 'controls': s.hideControls(); return true;
        case 'stats': s.unpinStats?.(); return true;
        case 'exit': return false;
      }
    });
  }, [holdsBack]);

  useRemote(event => {
    if (latest.current.active === false || !playerRemotePress(event)) return;
    if (fromViewer(event)) latest.current.activity?.();
    const actions = latest.current;
    if (event.mediaSeekRepeat) {
      if (actions.infoOpen || actions.menuOpen || (actions.liveKey && !actions.liveSteps)) return;
      actions.wake('timeline');
    }
    remotePress(event.eventType, actions, event.focus);
  });
}
