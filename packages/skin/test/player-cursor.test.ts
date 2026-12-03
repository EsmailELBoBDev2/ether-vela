import { expect, test } from 'bun:test';
import { hidesPlayerCursor } from '../src/widgets/player/cursor';

test('the cursor hides only during playback with idle chrome and no open UI or error', () => {
  const idle = { playing: true, chromeUp: false, menuOpen: false, sheetOpen: false, failed: false };
  expect(hidesPlayerCursor(idle)).toBe(true);
  for (const key of Object.keys(idle) as (keyof typeof idle)[]) {
    expect(hidesPlayerCursor({ ...idle, [key]: !idle[key] })).toBe(false);
  }
});
