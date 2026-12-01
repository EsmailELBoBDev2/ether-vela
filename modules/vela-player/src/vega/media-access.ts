import type { MediaAccess } from '@vela/player-api';

let access: MediaAccess | null = null;
export const setMediaAccess = (next: MediaAccess | null) => { access = next; };

export async function mediaURL(path: string) {
  const grant = access;
  if (!grant) throw new Error('Media session unavailable');
  const url = new URL(path, grant.origin);
  const prefix = grant.pathPrefix.endsWith('/') ? grant.pathPrefix : `${grant.pathPrefix}/`;
  if (url.origin !== grant.origin || url.username || url.password || url.hash || (url.pathname !== grant.pathPrefix && !url.pathname.startsWith(prefix))) {
    throw new Error('Media is outside the active session');
  }
  const authorised = grant.nativeURL ? await grant.nativeURL(url.href) : url.href;
  if ((!grant.nativeURL && Object.keys(await grant.headers()).length) || access !== grant) {
    throw new Error('Media authorization unavailable');
  }
  return authorised;
}
