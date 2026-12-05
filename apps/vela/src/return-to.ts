/** Only app-local routes may survive an authentication round trip. */
export function safeReturnTo(value: string | string[] | undefined): string {
  const candidate = Array.isArray(value) ? value[0] : value;
  if (!candidate || !candidate.startsWith('/') || candidate.startsWith('//')) return '/';
  const pathname = candidate.split(/[?#]/, 1)[0];
  return pathname === '/sign-in' || pathname === '/connect' ? '/' : candidate;
}

type RouteOwner = { serverId: string; viewerId: string; accountId?: string };

export function routeOwner({ serverId, viewerId, accountId }: RouteOwner): string {
  return serverId && viewerId ? JSON.stringify([serverId, accountId ?? '', viewerId]) : '';
}

/** A cold deep link has a server but no previous viewer. A suspended route has both. */
export function scopedReturnTo(
  value: string | string[] | undefined,
  server: string | undefined,
  owner: string | undefined,
  current: RouteOwner,
): string {
  if (!server || server !== current.serverId || owner && owner !== routeOwner(current)) return '/';
  return safeReturnTo(value);
}
