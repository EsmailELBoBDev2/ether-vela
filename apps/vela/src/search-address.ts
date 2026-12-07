// The web address reflects the open search query as `/search?q=` for reloads and shared links.
// Typing rewrites the current history entry without remounting the field.

/** How long the address waits for typing to pause before it is rewritten. */
export const SEARCH_ADDRESS_DELAY_MS = 300;

interface Address {
  pathname: string;
  search: string;
  hash?: string;
}

/** The app path below the export base (`/vela/search` → `/search`), or undefined outside it. */
function appPath(pathname: string, base: string): string | undefined {
  const root = base.replace(/\/+$/, '');
  if (!root) return pathname || '/';
  if (pathname === root) return '/';
  return pathname.startsWith(`${root}/`) ? pathname.slice(root.length) : undefined;
}

/** Whether this address belongs to the shareable search route. */
export function isSearchPlace(pathname: string, base = ''): boolean {
  const path = appPath(pathname, base);
  return path === '/search' || path === '/search/';
}

/** The query the address carries: '' at a search place without one, undefined elsewhere. */
export function addressQuery(address: Address, base = ''): string | undefined {
  if (!isSearchPlace(address.pathname, base)) return undefined;
  return new URLSearchParams(address.search).get('q') ?? '';
}

/** A newly opened visit takes its query from the current address or the host route. */
export function openingSearchQuery(routeQuery: string | string[] | undefined, address?: Address, base = ''): string {
  const fromAddress = address && addressQuery(address, base);
  if (fromAddress !== undefined) return fromAddress;
  return Array.isArray(routeQuery) ? routeQuery[0] ?? '' : routeQuery ?? '';
}

/** A sign-in return target is already app-relative and may arrive before history updates. */
export function returnSearchQuery(href: string): string {
  const target = href.split('#', 1)[0] ?? '';
  const separator = target.indexOf('?');
  if (separator < 0) return '';
  return addressQuery({ pathname: target.slice(0, separator), search: target.slice(separator) }) ?? '';
}

/** The address that carries `query` in place of the current one (other parameters and the hash
 * kept), or undefined when the address already carries it or search does not draw here. */
export function searchAddress(address: Address, query: string, base = ''): string | undefined {
  const current = addressQuery(address, base);
  if (current === undefined || current === query) return undefined;
  const params = new URLSearchParams(address.search);
  if (query) params.set('q', query);
  else params.delete('q');
  const search = params.toString();
  return `${address.pathname}${search ? `?${search}` : ''}${address.hash ?? ''}`;
}
