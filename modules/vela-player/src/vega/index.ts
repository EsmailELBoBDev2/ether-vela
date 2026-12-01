import type { MediaAccess, PlayerCapabilities, VelaPlayerModule } from '@vela/player-api';
export { VelaPlayerView } from './view';
export type { MediaAccess, VelaPlayerViewProps } from '@vela/player-api';

const capabilities: PlayerCapabilities = {
  containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac'], subtitleFormats: [],
  hls: false, mse: false, hdr: [], maxWidth: 1920, maxHeight: 1080,
};

let access: MediaAccess | null = null;
export const VelaPlayer: VelaPlayerModule = {
  setMediaAccess: next => { access = next; },
  capabilities: async () => capabilities,
  audioCapabilities: async () => ({ ...capabilities, audioCodecs: [] }),
};

export async function mediaURL(path: string) {
  const grant = access;
  if (!grant) throw new Error('Media session unavailable');
  const url = new URL(path, grant.origin);
  const prefix = grant.pathPrefix.endsWith('/') ? grant.pathPrefix : `${grant.pathPrefix}/`;
  if (url.origin !== grant.origin || (url.pathname !== grant.pathPrefix && !url.pathname.startsWith(prefix))) {
    throw new Error('Media is outside the active session');
  }
  const authorised = grant.nativeURL ? await grant.nativeURL(url.href) : url.href;
  if ((!grant.nativeURL && Object.keys(await grant.headers()).length) || access !== grant) {
    throw new Error('Media authorization unavailable');
  }
  return authorised;
}

export const canEmbed = () => false;
export const VelaEmbedView = () => null;
export const velaDownloads = undefined;
export const pictureInPicture = () => false;
export const deviceProfile = () => null;
export const sampleUIFrames = async (_enabled: boolean) => undefined;
export const claimPlayPause = (_listener: () => void) => () => {};
export const onNetwork = (listener: (metered: boolean) => void) => {
  listener(false);
  return () => {};
};
