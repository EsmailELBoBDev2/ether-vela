import { expect, test } from 'bun:test';
import { defaultPlaybackChoices, storedPlayerSettings } from '../src/store/player-settings';

test('old and invalid viewer settings get the playback defaults', () => {
  expect(storedPlayerSettings({ picture: 'fill' })).toMatchObject(defaultPlaybackChoices);
  expect(storedPlayerSettings({
    skipIntro: true, skipCredits: 'sometimes', skipRecap: 'skip', skipPreview: false, seekBack: 20, seekForward: '15', upNextSeconds: 30,
  })).toMatchObject(defaultPlaybackChoices);
});

test('independent skip modes and directions round-trip as viewer settings', () => {
  const choices = { skipIntro: 'automatic', skipCredits: 'off', skipRecap: 'off', skipPreview: 'automatic', seekBack: 15, seekForward: 30, upNextSeconds: 20 };
  expect(storedPlayerSettings(JSON.parse(JSON.stringify(storedPlayerSettings(choices))))).toMatchObject(choices);
});

test('showing the cast defaults to on and an explicit off survives storage', () => {
  expect(storedPlayerSettings({}).showCastWhenPaused).toBe(true);
  expect(storedPlayerSettings({ showCastWhenPaused: 'off' }).showCastWhenPaused).toBe(true);
  const choices = storedPlayerSettings({ showCastWhenPaused: false });
  expect(storedPlayerSettings(JSON.parse(JSON.stringify(choices))).showCastWhenPaused).toBe(false);
});
