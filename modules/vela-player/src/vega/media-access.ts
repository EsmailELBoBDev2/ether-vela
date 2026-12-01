import type { MediaAccess } from '@vela/player-api';

let access: MediaAccess | null = null;
let brokerOrigin: string | undefined;
export const setBrokerOrigin = (origin: string) => { brokerOrigin = new URL(origin).origin; };
export const setMediaAccess = (next: MediaAccess | null) => { access = next; };

export async function mediaURL(path: string) {
  const grant = access;
  const origin = grant?.origin ?? brokerOrigin;
  if (!origin) throw new Error('Media session unavailable');
  const url = new URL(path, origin);
  const scope = grant?.pathPrefix ?? '/sessions/media/';
  const prefix = scope.endsWith('/') ? scope : `${scope}/`;
  if (/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)|[\\]/i.test(url.pathname) || url.origin !== origin || url.username || url.password || url.hash || (url.pathname !== scope && !url.pathname.startsWith(prefix))) {
    throw new Error('Media is outside the active session');
  }
  // Ether plans already carry scoped broker grants.
  if (!grant) return url.href;
  const authorised = grant.nativeURL ? await grant.nativeURL(url.href) : url.href;
  if ((!grant.nativeURL && Object.keys(await grant.headers()).length) || access !== grant) {
    throw new Error('Media authorization unavailable');
  }
  return authorised;
}
