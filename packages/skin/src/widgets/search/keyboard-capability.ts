import { Platform } from 'react-native';
import { ownKeyboard } from '../common/tv-keyboard-model';

/** Whether search offers the Vela keyboard alongside the system text field. */
export const offersVelaSearchKeyboard = ownKeyboard(Platform.OS, Platform.isTV);
