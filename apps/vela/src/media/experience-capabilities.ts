import { Platform } from 'react-native';

/** The reader's DOM surface is available on iOS and Android phones and tablets. */
export function canReadBooks(): boolean {
  return !Platform.isTV && (Platform.OS === 'ios' || Platform.OS === 'android');
}
