import { usesOwnTvKeyboard } from '../../tv-focus';

/** Whether search offers the Vela keyboard alongside the system text field. */
export function offersVelaSearchKeyboard(): boolean {
  return usesOwnTvKeyboard();
}
