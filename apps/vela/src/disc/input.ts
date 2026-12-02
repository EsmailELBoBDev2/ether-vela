import type { DiscStream } from '@vela/core';

export function discFrame(viewport: { width: number; height: number }, stream: Pick<DiscStream, 'width' | 'height'>) {
  const aspect = stream.width / stream.height;
  const width = Math.min(viewport.width, viewport.height * aspect);
  const height = Math.min(viewport.height, viewport.width / aspect);
  return { width, height, left: (viewport.width - width) / 2, top: (viewport.height - height) / 2 };
}

export function discPointer(x: number, y: number, frame: { width: number; height: number }) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || frame.width <= 0 || frame.height <= 0 ||
    x < 0 || y < 0 || x > frame.width || y > frame.height) return;
  return { x: x / frame.width, y: y / frame.height };
}

export const DISC_REMOTE_PAD_SIZE = 148;

export interface DiscRemoteInsets { top: number; right: number; bottom: number }

/** Keep the pad out of the picture when there is room in the lower letterbox. */
export function discRemotePosition(pictureTop: number, insets: DiscRemoteInsets) {
  const back = { top: insets.top + 12, right: insets.right + 12 };
  const bottom = insets.bottom + 20;
  const pad = pictureTop >= bottom + DISC_REMOTE_PAD_SIZE
    ? { bottom, alignSelf: 'center' as const }
    : { top: back.top + 52, right: back.right };
  return { pad, back };
}
