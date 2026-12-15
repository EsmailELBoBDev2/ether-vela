import { isTvFocus } from '../../tv-focus';

export type PlayerBackAction = 'menu' | 'info' | 'controls' | 'stats' | 'exit';

interface WatchBackState {
  routeFocused: boolean;
  upNext: boolean;
  menuOpen: boolean;
  info: boolean;
  failed: boolean;
  disc: boolean;
  controlsVisible: boolean;
  /** This device's setting: Back leaves the player rather than hiding the controls. */
  backExits?: boolean;
  statsShown?: boolean;
}

export function watchBackAction({ routeFocused, upNext, menuOpen, info, failed, disc, controlsVisible, backExits, statsShown }: WatchBackState): PlayerBackAction {
  const tv = isTvFocus();
  if (upNext && routeFocused) return 'menu';
  // Disc transport and hosts without native TV focus keep the existing menu fallback.
  if (!info && (disc || (!tv && !statsShown))) return menuOpen && !disc ? 'menu' : 'exit';
  if (!routeFocused) return 'exit';
  if (menuOpen) return 'menu';
  if (failed) return 'exit';
  if (info) return 'info';
  if (tv && controlsVisible && !backExits) return 'controls';
  return statsShown ? 'stats' : 'exit';
}
