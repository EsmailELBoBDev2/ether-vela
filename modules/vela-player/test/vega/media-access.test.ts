import { afterEach, expect, test } from 'bun:test';
import { mediaURL, resolvePlaylistReference, setBrokerOrigin, setMediaAccess } from '../../src/vega/media-access';

const origin = 'http://ether.test';
const scope = { origin, pathPrefix: '/sessions/', headers: async () => ({}) };

afterEach(() => setMediaAccess(null));

test('Vega only attaches media inside the selected server scope', async () => {
  setMediaAccess(scope);
  expect(await mediaURL('/sessions/media/video.mp4')).toBe(`${origin}/sessions/media/video.mp4`);
  await expect(mediaURL('/sessions-old/video.mp4')).rejects.toThrow('outside');
  await expect(mediaURL('http://other.test/sessions/video.mp4')).rejects.toThrow('outside');
});

test('Vega refuses header-dependent URL mode without a native attachment grant', async () => {
  setMediaAccess({ ...scope, headers: async () => ({ Authorization: 'test' }) });
  await expect(mediaURL('/sessions/media/video.mp4')).rejects.toThrow('authorization unavailable');
});

test('Vega discards an attachment that completes after the grant changed', async () => {
  let finish!: (url: string) => void;
  setMediaAccess({ ...scope, nativeURL: () => new Promise(resolve => { finish = resolve; }) });
  const resolving = mediaURL('/sessions/media/video.mp4');
  setMediaAccess(null);
  finish(`${origin}/sessions/media/video.mp4`);
  await expect(resolving).rejects.toThrow('authorization unavailable');
});


test('a self-authorized Ether plan stays within the pinned broker scope', async () => {
  setBrokerOrigin(origin);
  expect(await mediaURL('/sessions/media/video.mp4?grant=test')).toBe(`${origin}/sessions/media/video.mp4?grant=test`);
  await expect(mediaURL('/sessions/media/../other')).rejects.toThrow('outside');
  await expect(mediaURL('http://other.test/sessions/media/video.mp4')).rejects.toThrow('outside');
});


test('relative HLS references resolve to the media playlist directory', () => {
  const playlist = `${origin}/sessions/media/title/playlist.m3u8?grant=playlist`;
  expect(resolvePlaylistReference('part.m4s?grant=part', playlist).href)
    .toBe(`${origin}/sessions/media/title/part.m4s?grant=part`);
  expect(resolvePlaylistReference('/sessions/media/init.mp4', playlist).href)
    .toBe(`${origin}/sessions/media/init.mp4`);
});
