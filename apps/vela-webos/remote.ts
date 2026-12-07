const keys: Readonly<Partial<Record<number, string>>> = {
  461: 'Escape',
  403: 'ColorF0Red',
  404: 'ColorF1Green',
  405: 'ColorF2Yellow',
  406: 'ColorF3Blue',
  415: 'MediaPlay',
  19: 'MediaPause',
  413: 'MediaStop',
  417: 'MediaFastForward',
  412: 'MediaRewind',
};

export function remoteKey(code: number): string | undefined {
  return keys[code];
}
