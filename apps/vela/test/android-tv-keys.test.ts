import { expect, test } from 'bun:test';
const withAndroidTVKeys = require('../plugins/android-tv-keys.js') as (config: object) => {
  mods: { android: { mainActivity(config: object): Promise<{ modResults: { contents: string } }> } };
};

async function mainActivity(): Promise<string> {
  const config = withAndroidTVKeys({ name: 'vela', slug: 'vela' });
  const result = await config.mods.android.mainActivity({
    ...config,
    modResults: { language: 'kt', contents: 'class MainActivity : ReactActivity() {\n  override fun onCreate(state: Bundle?) {\n    super.onCreate(null)\n  }\n}\n' },
    modRequest: { platform: 'android', modName: 'mainActivity', projectRoot: '.', platformProjectRoot: '.', introspect: false },
    modRawConfig: config,
  });
  return result.modResults.contents;
}

const body = (source: string, name: string) => {
  const start = source.indexOf(`private fun ${name}(`);
  expect(start).toBeGreaterThan(-1);
  const end = source.indexOf('\n  private ', start + 1);
  return source.slice(start, end < 0 ? undefined : end);
};

test('an intent grid resolves Left and Right against its own layout direction for reservation, steps and exit', async () => {
  const source = await mainActivity();
  expect(source.split('{').length).toBe(source.split('}').length);
  const step = body(source, 'velaGridStep');
  expect(step).toContain('"left" -> if (velaGridRtl(grid)) "forward" else "backward"');
  expect(step).toContain('"right" -> if (velaGridRtl(grid)) "backward" else "forward"');
  expect(body(source, 'velaGridRtl')).toContain('grid.layoutDirection == android.view.View.LAYOUT_DIRECTION_RTL');
  // Reservation: the grid's rows step forward and back, never by the physical key.
  const reserve = body(source, 'isVelaIntentKey');
  expect(reserve).toContain('when (velaGridStep(grid, type))');
  expect(reserve).toContain('"forward" -> index + 1 < total && (index + 1) % columns != 0');
  expect(reserve).toContain('"backward" -> index % columns > 0');
  // Exit: the forward step from a row's end in either direction; a right-to-left grid is not refused.
  const exit = body(source, 'isVelaIntentEnd');
  expect(exit).toContain('if (velaGridStep(grid, type) != "forward") return false');
  expect(exit).not.toContain('LAYOUT_DIRECTION_RTL');
  // The press reports the direction it was reserved in, and only a fresh press is the exit.
  const reported = source.slice(source.indexOf('if (gridIntent && grid != null && velaGridRtl(grid)'), source.indexOf('putBoolean("gridRtl", true)') + 30);
  expect(reported).toContain('?.startsWith("vela-grid-intent:") == true');
  // A rail still reserves Left and Right by the key, so it never reports the grid's direction.
  const rail = body(source, 'isVelaIntentKey');
  expect(rail.slice(rail.indexOf('vela-rail-position'), rail.indexOf('vela-grid-intent'))).toContain('"left" -> index > 0');
  expect(source).toContain('if (gridEnd && event.repeatCount == 0) putBoolean("gridExit", true)');
  expect(source).toContain('if (gridHeld || gridIntent || gridEnd) return true');
});
