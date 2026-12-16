/** An explicit viewer choice takes precedence over the host's keyboard fact. */
export function tvKeyboardEnabled(saved: string | null | undefined, hasHardwareKeyboard: boolean | undefined): boolean {
  if (saved === '1' || saved === '0') return saved === '1';
  return hasHardwareKeyboard === false;
}
