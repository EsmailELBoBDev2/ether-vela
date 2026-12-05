/** The highlighted page tab takes precedence over the shell's current section. */
export function sectionBackTarget<T>({ active, contentFocused, current, tab, navigation }: {
  active: boolean;
  contentFocused: boolean;
  current: T | null;
  tab: T | undefined;
  navigation: T | undefined;
}): T | undefined {
  const target = tab ?? navigation;
  return active && contentFocused && target !== current ? target : undefined;
}
