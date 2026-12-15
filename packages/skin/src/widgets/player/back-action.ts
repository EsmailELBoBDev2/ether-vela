import { isTvFocus } from '../../tv-focus';

export type PlayerBackAction = 'menu' | 'info' | 'controls' | 'exit';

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
}

export function watchBackAction({ routeFocused, upNext, menuOpen, info, failed, disc, controlsVisible, backExits }: WatchBackState): PlayerBackAction {
  const tv = isTvFocus();
  if (upNext && routeFocused) return 'menu';
  // Disc transport and hosts without native TV focus keep the existing menu fallback.
  if (!info && (!tv || disc)) return menuOpen && !disc ? 'menu' : 'exit';
  if (!routeFocused) return 'exit';
  if (menuOpen) return 'menu';
  if (failed) return 'exit';
  if (info) return 'info';
  return tv && controlsVisible && !backExits ? 'controls' : 'exit';
}
