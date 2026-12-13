import { expect, test } from 'bun:test';
import { playVersionCode } from '../../../apps/vela/plugins/play-version.js';
import { bundleRequest, jwtClaims, releaseTracks, trackRelease } from '../play';

test('Play version ranges are monotonic and disjoint', () => {
  expect([playVersionCode(2087, false), playVersionCode(2087, true)]).toEqual([2087, 1002087]);
  expect(playVersionCode(2088, true)).toBe(1002088);
  expect(playVersionCode(999999, false)).toBeLessThan(playVersionCode(1, true));
  for (const invalid of [undefined, 0, 1.5, 1000000]) {
    expect(() => playVersionCode(invalid, false)).toThrow();
  }
});

test('JWT assertion targets Google OAuth with the Play scope and a one-hour lifetime', () => {
  expect(jwtClaims('release@example.test', 10000)).toEqual({
    iss: 'release@example.test',
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token',
    iat: 10000,
    exp: 13600,
  });
});

test('publishes both artifacts to shared tracks when Play has no dedicated TV tracks', () => {
  const available = ['alpha', 'beta', 'internal', 'production'];
  expect(releaseTracks(undefined, available)).toEqual([
    { track: 'internal', artifacts: ['phone', 'tv'] },
    { track: 'alpha', artifacts: ['phone', 'tv'] },
  ]);
  expect(releaseTracks(['beta', 'alpha', 'beta'], available)).toEqual([
    { track: 'beta', artifacts: ['phone', 'tv'] },
    { track: 'alpha', artifacts: ['phone', 'tv'] },
  ]);
});

test('routes the TV artifact to the dedicated track and the phone artifact to the default track', () => {
  expect(releaseTracks(['alpha'], ['alpha', 'tv:alpha'])).toEqual([
    { track: 'alpha', artifacts: ['phone'] },
    { track: 'tv:alpha', artifacts: ['tv'] },
  ]);
  expect(releaseTracks(['alpha', 'tv:living-room', 'tv:living-room'], ['alpha', 'tv:living-room'])).toEqual([
    { track: 'alpha', artifacts: ['phone'] },
    { track: 'tv:living-room', artifacts: ['tv'] },
  ]);
  expect(releaseTracks(['alpha'], ['alpha', 'tv:living-room'], 'living-room')).toEqual([
    { track: 'alpha', artifacts: ['phone'] },
    { track: 'tv:living-room', artifacts: ['tv'] },
  ]);
  expect(releaseTracks(['tv:alpha'], ['tv:alpha'])).toEqual([{ track: 'tv:alpha', artifacts: ['tv'] }]);
});

test('rejects missing, malformed and production track IDs', () => {
  expect(() => releaseTracks(undefined, ['internal', 'tv:alpha'])).toThrow('No matching testing track in Play Console (alpha)');
  expect(() => releaseTracks(['internal'], ['internal', 'tv:alpha'])).toThrow('No matching testing track in Play Console (tv:internal)');
  expect(() => releaseTracks(['tv:alpha'], ['alpha'])).toThrow('No matching testing track in Play Console (tv:alpha)');
  for (const track of ['production', 'tv:production', 'wear:alpha', 'tv:tv:alpha']) {
    expect(() => releaseTracks([track], [track])).toThrow('Use an existing testing track');
  }
});

test('a track update puts both bundles into a single completed release with localized notes', () => {
  const codes = [2087, 1002087];
  expect(trackRelease('internal', codes, ' Fix browse focus. ')).toEqual({
    track: 'internal',
    releases: [{
      status: 'completed',
      versionCodes: ['2087', '1002087'],
      releaseNotes: [{ language: 'en-US', text: 'Fix browse focus.' }],
    }],
  });
  expect(Array.from(trackRelease('alpha', codes, '😀'.repeat(501)).releases[0].releaseNotes[0].text)).toHaveLength(500);
});

test('bundle uploads use the edit media endpoint with a binary body', () => {
  const artifact = new Blob(['bundle']);
  expect(bundleRequest('/androidpublisher/v3/applications/app.ether.vela/edits/1', artifact)).toEqual({
    path: '/upload/androidpublisher/v3/applications/app.ether.vela/edits/1/bundles?uploadType=media',
    init: { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: artifact },
  });
});
