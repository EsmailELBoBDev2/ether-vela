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
