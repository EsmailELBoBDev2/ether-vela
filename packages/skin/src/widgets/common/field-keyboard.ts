import type { KeyboardKind } from './tv-keyboard-model';

export function fieldKeyboardKind(input: {
  secureTextEntry?: boolean;
  keyboardType?: string;
  inputMode?: string;
  returnKeyType?: string;
}): KeyboardKind {
  if (input.secureTextEntry) return 'password';
  if (input.keyboardType === 'url' || input.inputMode === 'url') return 'url';
  if (input.returnKeyType === 'search' || input.inputMode === 'search') return 'search';
  return 'username';
}
