import type { ActivePicture } from '../../../packages/protocol/types';

const MAX_UNCROPPED_ASPECT = 16 / 9;
const FULL_FRAME: ActivePicture = { x: 0, y: 0, width: 1, height: 1 };

/** Fit the active picture in the settled card and locate the full decoded frame behind its clip. */
export function cardPreviewPicture(
  video: { width: number; height: number },
  artworkHeight: number,
  maxWidth: number,
  activePicture?: ActivePicture,
) {
  const rect = activePicture ?? FULL_FRAME;
  const aspect = (video.width * rect.width) / (video.height * rect.height);
  const cardAspect = activePicture ? aspect : Math.min(aspect, MAX_UNCROPPED_ASPECT);
  const width = Math.min(artworkHeight * cardAspect, maxWidth);
  const height = width / aspect;
  const frameWidth = width / rect.width;
  const frameHeight = height / rect.height;
  return {
    cardAspect,
    viewport: { width, height },
    frame: { width: frameWidth, height: frameHeight, left: -rect.x * frameWidth, top: -rect.y * frameHeight },
  };
}
