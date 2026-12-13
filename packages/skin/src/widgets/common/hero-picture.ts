import type { ActivePicture } from '@vela/protocol/types';

/** Cover with the active picture while keeping the decoded frame in its original aspect. */
export function heroPictureFrame(box: { width: number; height: number }, aspect: number, picture: ActivePicture) {
  if (box.width <= 0 || box.height <= 0 || !Number.isFinite(aspect) || aspect <= 0) return undefined;
  const height = Math.max(box.width / (aspect * picture.width), box.height / picture.height);
  const width = height * aspect;
  return {
    width,
    height,
    left: (box.width - picture.width * width) / 2 - picture.x * width,
    top: (box.height - picture.height * height) / 2 - picture.y * height,
  };
}
