import type { ActivePicture } from '../../../packages/protocol/types';

const MAX_UNMARKED_ASPECT = 16 / 9;
const FULL_FRAME: ActivePicture = { x: 0, y: 0, width: 1, height: 1 };

/** Cover the settled card with the active picture, centering any horizontal crop. */
export function cardPreviewPicture(
  video: { width: number; height: number },
  artworkHeight: number,
  maxWidth: number,
  activePicture?: ActivePicture,
) {
  const rect = activePicture ?? FULL_FRAME;
  const aspect = (video.width * rect.width) / (video.height * rect.height);
  const cardAspect = activePicture ? aspect : Math.min(aspect, MAX_UNMARKED_ASPECT);
  const width = Math.min(artworkHeight * cardAspect, maxWidth);
  const pictureWidth = artworkHeight * aspect;
  const frameWidth = pictureWidth / rect.width;
  const frameHeight = artworkHeight / rect.height;
  return {
    cardAspect,
    viewport: { width, height: artworkHeight },
    frame: {
      width: frameWidth,
      height: frameHeight,
      left: (width - pictureWidth) / 2 - rect.x * frameWidth,
      top: -rect.y * frameHeight,
    },
  };
}
