export type PlayerBackAction = 'menu' | 'info' | 'controls' | 'exit';

export function playerBackAction(routeFocused: boolean, menuOpen: boolean, infoOpen: boolean, controlsVisible: boolean): PlayerBackAction {
  if (!routeFocused) return 'exit';
  if (menuOpen) return 'menu';
  if (infoOpen) return 'info';
  return controlsVisible ? 'controls' : 'exit';
}
