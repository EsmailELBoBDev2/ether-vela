import { Platform } from 'react-native';
import { searchLinkTerm, systemSearch } from '../src/system-search';

/** On Apple TV a search link (`vela://search?q=`) takes the path the system's in-app search
 * takes (src/system-search.ts): it waits for sign-in and a viewer, then opens Search with the term
 * in the field (over a player too, as before). Every other link, and every link elsewhere, is
 * routed as it is. */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string | null {
  if (Platform.OS !== 'ios' || !Platform.isTV) return path;
  const term = searchLinkTerm(path);
  if (term === undefined) return path;
  systemSearch.deliver(term, 'link');
  // A cold start opens as from the Home Screen; Search follows once the app can search.
  return initial ? '/' : null;
}
