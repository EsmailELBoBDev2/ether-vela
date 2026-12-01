import { expect, test } from 'bun:test';
import { playVersionCode } from '../../../apps/vela/plugins/play-version.js';
import { bundleRequest, jwtClaims, testTrack, trackRelease } from '../play';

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

test('each testing track carries its own completed version and localized notes', () => {
  const tracks = ['internal', 'tv:qa', 'tv:alpha', 'production'];
  expect(testTrack('internal', false, tracks)).toBe('internal');
  expect(testTrack('internal', true, tracks)).toBe('tv:qa');
  expect(testTrack('alpha', true, tracks)).toBe('tv:alpha');
  expect(() => testTrack('internal', true, ['internal'])).toThrow('No matching testing track');
  expect(() => testTrack('production', false, tracks)).toThrow();
  expect(trackRelease('tv:qa', 1002087, ' Fix browse focus. ')).toEqual({
    track: 'tv:qa',
    releases: [{
      status: 'completed',
      versionCodes: ['1002087'],
      releaseNotes: [{ language: 'en-US', text: 'Fix browse focus.' }],
    }],
  });
  expect(Array.from(trackRelease('qa', 2087, '😀'.repeat(501)).releases[0].releaseNotes[0].text)).toHaveLength(500);
});

test('bundle uploads use the edit media endpoint with a binary body', () => {
  const artifact = new Blob(['bundle']);
  expect(bundleRequest('/androidpublisher/v3/applications/app.ether.vela/edits/1', artifact)).toEqual({
    path: '/upload/androidpublisher/v3/applications/app.ether.vela/edits/1/bundles?uploadType=media',
    init: { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: artifact },
  });
});
