// Text with no size of its own is 16 CSS px everywhere. On a TV that follows the canvas and Interface
// size like every stated size: Prism's sidebar names were twice the size of Search and Home.
import { describe, expect, mock, test } from 'bun:test';

mock.module('react-native', () => ({ Platform: { OS: 'android', isTV: true } }));
const { fontSizeOf } = await import('../src/css');
const { inheritText, ROOT_TEXT } = await import('../src/text-inheritance');
type Viewport = import('../src/css').Viewport;

const insets = { top: 0, right: 0, bottom: 0, left: 0 };
const screen = (width: number, height: number, tvInterfaceSize?: Viewport['tvInterfaceSize']): Viewport => ({ width, height, insets, tvInterfaceSize });

describe('text with no size of its own', () => {
  for (const [name, viewport, points] of [
    ['Android TV, Small', screen(960, 540, 'small'), 10],
    ['Android TV, Large', screen(960, 540, 'large'), 14],
    ['Apple TV, Small', screen(1920, 1080, 'small'), 20],
    ['Apple TV, Normal', screen(1920, 1080, 'normal'), 24],
    ['a phone', screen(390, 844), 16],
  ] as const) {
    test(name, () => {
      expect(inheritText(ROOT_TEXT, {}, viewport).fontSize).toBe(points);
      expect(inheritText(ROOT_TEXT, { 'font-weight': '600' }, viewport).fontSize).toBe(points);
      expect(fontSizeOf('16px', 0, { viewport, fontSize: 0, axis: 'x' })).toBe(points);
    });
  }

  test('equal roots are one object, so boxes below do not redraw', () => {
    expect(inheritText(ROOT_TEXT, {}, screen(960, 540, 'small'))).toBe(inheritText(ROOT_TEXT, {}, screen(960, 540, 'small')));
  });

  test('a stated size passes down in points', () => {
    const viewport = screen(960, 540, 'small');
    const bar = inheritText(ROOT_TEXT, { 'font-size': '16px' }, viewport);
    expect(inheritText(bar, { color: '#fff' }, viewport).fontSize).toBe(10);
  });
});
