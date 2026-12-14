import type { MediaAccess } from '@vela/player-api';

let access: MediaAccess | null = null;
let brokerOrigin: string | undefined;
export const setBrokerOrigin = (origin: string) => {
  brokerOrigin = origin ? new URL(origin).origin : undefined;
};
export const setMediaAccess = (next: MediaAccess | null) => { access = next; };

export function mediaReference(path: string, grant = access) {
  const origin = grant?.origin ?? brokerOrigin;
  if (!origin) throw new Error('Media session unavailable');
  const url = new URL(path, origin);
  const scope = grant?.pathPrefix ?? '/sessions/media/';
  const prefix = scope.endsWith('/') ? scope : `${scope}/`;
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || /(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)|[\\]/i.test(url.pathname) || url.origin !== origin || url.username || url.password || url.hash || (url.pathname !== scope && !url.pathname.startsWith(prefix))) {
    throw new Error('Media is outside the active session');
  }
  return url;
}

export async function mediaURL(path: string) {
  const grant = access;
  const url = mediaReference(path, grant);
  if (!grant) return url.href;
  const authorised = grant.nativeURL ? await grant.nativeURL(url.href) : url.href;
  if ((!grant.nativeURL && Object.keys(await grant.headers()).length) || access !== grant) {
    throw new Error('Media authorization unavailable');
  }
  return mediaReference(authorised, grant).href;
}

/** MSE and sidecars use self-authorizing broker URLs. */
export async function mediaRequest(path: string, request: RequestInit) {
  const grant = access;
  const url = mediaReference(path, grant);
  // Vega's RN networking can follow redirects below fetch(). Ether's
  // self-authorizing media URLs need no ambient authorization headers.
  if (grant && Object.keys(await grant.headers()).length) throw new Error('Header-authenticated MSE is unavailable');
  if (access !== grant || request.signal?.aborted) throw new Error('Media authorization unavailable');
  const response = await fetch(url.href, { ...request, redirect: 'error', credentials: 'omit' });
  if (access !== grant || response.redirected || (response.status >= 300 && response.status < 400) || (response.url && response.url !== url.href)) {
    throw new Error('Media request was redirected or retired');
  }
  return response;
}
