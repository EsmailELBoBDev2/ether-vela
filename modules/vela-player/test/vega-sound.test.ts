import { expect, test } from 'bun:test';
import { vegaSound } from '../src/vega/sound';

test('Vega applies the app sound settings after a silent start', () => {
  const sound = { muted: false, volume: 0.35 };
  expect(vegaSound(sound, true)).toEqual({ muted: true, volume: 0 });
  expect(vegaSound(sound, false)).toEqual(sound);
  expect(vegaSound({ ...sound, muted: true }, false)).toEqual({ muted: true, volume: 0.35 });
  expect(vegaSound(undefined, false)).toEqual({ muted: false, volume: 1 });
});
