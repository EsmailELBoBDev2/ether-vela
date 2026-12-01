import type { PlayerCapabilities, VelaPlayerModule } from '@vela/player-api';
import { setMediaAccess } from './media-access';
export { VelaPlayerView } from './view';
export type { MediaAccess, VelaPlayerViewProps } from '@vela/player-api';

const capabilities: PlayerCapabilities = {
  containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: ['aac'], subtitleFormats: [],
  hls: false, mse: true, hdr: [], maxWidth: 1920, maxHeight: 1080,
};

export const VelaPlayer: VelaPlayerModule = {
  setMediaAccess,
  capabilities: async () => capabilities,
  audioCapabilities: async () => ({ ...capabilities, audioCodecs: [] }),
};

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
