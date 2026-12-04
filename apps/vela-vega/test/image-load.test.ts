import { expect, test } from 'bun:test';
import { imageLoadEvent } from '../src/image-load';

test('native artwork dimensions reach shared callers as an Expo Image load event', () => {
  expect(imageLoadEvent({ uri: 'image.jpg', width: 1920, height: 1080 })).toEqual({
    cacheType: 'none',
    source: { url: 'image.jpg', width: 1920, height: 1080, mediaType: null },
  });
});

test('missing native source metadata leaves the dimensions unknown', () => {
  expect(imageLoadEvent(undefined, 'requested.jpg').source).toEqual({
    url: 'requested.jpg', width: 0, height: 0, mediaType: null,
  });
});
