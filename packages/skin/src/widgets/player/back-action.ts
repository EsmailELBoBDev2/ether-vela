export type PlayerBackAction = 'menu' | 'info' | 'controls' | 'stats' | 'exit';

/** What Back does on the player: closes a menu, then Info, then hides the controls (where Back does that), then
 * unpins shown performance stats, and only then leaves. */
export function playerBackAction(routeFocused: boolean, menuOpen: boolean, infoOpen: boolean, controlsVisible: boolean, statsShown = false): PlayerBackAction {
  if (!routeFocused) return 'exit';
  if (menuOpen) return 'menu';
  if (infoOpen) return 'info';
  if (controlsVisible) return 'controls';
  return statsShown ? 'stats' : 'exit';
}
