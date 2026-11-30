import type { DiscKey, DiscStream } from '../../../../packages/protocol/disc';

const keys: Readonly<Record<string, DiscKey>> = {
  ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right',
  Enter: 'ok', ' ': 'ok', Backspace: 'back',
  Home: 'topMenu', ContextMenu: 'popupMenu',
  ColorF0Red: 'red', ColorF1Green: 'green', ColorF2Yellow: 'yellow', ColorF3Blue: 'blue',
  MediaPlay: 'play', MediaPause: 'pause', MediaStop: 'stop',
  MediaTrackNext: 'next', MediaTrackPrevious: 'previous',
  up: 'up', down: 'down', left: 'left', right: 'right',
  select: 'ok', menu: 'popupMenu', topMenu: 'topMenu', popupMenu: 'popupMenu',
  red: 'red', green: 'green', yellow: 'yellow', blue: 'blue',
  play: 'play', pause: 'pause', playPause: 'play', stop: 'stop',
  next: 'next', previous: 'previous', fastForward: 'next', rewind: 'previous',
};

export function discKey(value: string): DiscKey | undefined {
  if (/^[0-9]$/.test(value)) return `digit${value}` as DiscKey;
  return Object.hasOwn(keys, value) ? keys[value] : undefined;
}

export function discFrame(viewport: { width: number; height: number }, stream: Pick<DiscStream, 'width' | 'height'>) {
  const scale = Math.min(viewport.width / stream.width, viewport.height / stream.height);
  const width = stream.width * scale;
  const height = stream.height * scale;
  return { width, height, left: (viewport.width - width) / 2, top: (viewport.height - height) / 2 };
}

export function discPointer(x: number, y: number, frame: { width: number; height: number }) {
  if (!Number.isFinite(x) || !Number.isFinite(y) || frame.width <= 0 || frame.height <= 0 ||
    x < 0 || y < 0 || x > frame.width || y > frame.height) return;
  return { x: x / frame.width, y: y / frame.height };
}
