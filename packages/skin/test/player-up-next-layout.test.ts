import { sheetScale } from '../src/tv-scale';
import { expect, test } from 'bun:test';
import { upNextPanelLayout } from '../src/widgets/player/up-next-layout';

test('the Up Next card fits the safe frame on narrow, short and ten-foot layouts', () => {
  expect(upNextPanelLayout(360, 740, 16, 440)).toEqual({
    inset: 16, width: 328, padding: 10, gap: 6, artWidth: 96,
  });
  expect(upNextPanelLayout(844, 390, 40, 440)).toEqual({
    inset: 20, width: 440, padding: 10, gap: 6, artWidth: 96,
  });
  expect(upNextPanelLayout(1920, 1080, 40, 660)).toEqual({
    inset: 40, width: 660, padding: 14, gap: 10, artWidth: 136,
  });
});

test('the TV Up Next artwork, gaps and padding share the panel width scale', () => {
  const panel = (width: number, height: number) => {
    const scale = sheetScale(height, 'large');
    return upNextPanelLayout(width, height, 44 * scale, 440 * scale, scale);
  };
  const android = panel(960, 540);
  const tvos = panel(1920, 1080);
  for (const key of ['width', 'artWidth', 'padding', 'gap'] as const) {
    expect(android[key] * 2).toBeCloseTo(tvos[key]);
  }
  const room = panel(1280, 720);
  expect(room.width + 2 * room.inset).toBeLessThanOrEqual(1280);
});
