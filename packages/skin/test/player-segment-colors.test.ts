import { expect, test } from 'bun:test';
import { playerContrast, playerPalette } from '../src/widgets/player/palette';
import { segmentColors } from '../src/widgets/player/segment-colors';

/** Paints translucent `#rrggbbaa` layers over an opaque base, bottom first, as an opaque hex. */
function composite(base: string, ...layers: string[]): string {
  const channels = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  let rgb = channels(base);
  for (const layer of layers) {
    const alpha = layer.length === 9 ? parseInt(layer.slice(7), 16) / 255 : 1;
    rgb = channels(layer).map((c, i) => c * alpha + rgb[i]! * (1 - alpha));
  }
  return `#${rgb.map(c => Math.round(c).toString(16).padStart(2, '0')).join('')}`;
}

// A mid-grey skin ink passes the palette check, so it is kept: the case a focus fill broke.
for (const ink of ['#f5f1e9', '#ababab']) {
  test(`a segment's label stays legible whether or not it is focused (ink ${ink})`, () => {
    const p = playerPalette({ ink });
    expect(p.ink).toBe(ink);
    for (const video of ['#000000', '#ffffff']) {
      // The menu panel over the picture, then the segment row's track.
      const track = composite(video, p.popover!, p.control!);
      const other = segmentColors({ ink: p.ink!, inkInverse: p.inkInverse! }, false);
      expect(other.background).toBe('transparent');
      expect(playerContrast(other.label, track)).toBeGreaterThanOrEqual(4.5);
      const current = segmentColors({ ink: p.ink!, inkInverse: p.inkInverse! }, true);
      expect(playerContrast(current.label, current.background)).toBeGreaterThanOrEqual(4.5);
    }
  });
}
