import { expect, test } from 'bun:test';
import { earliestMediaEnd, mediaAttachmentKey } from '../src/media-attachment';

test('a seek can replace the media URL or timeline without changing its path ID', () => {
  const original = { url: 'https://media.example/old.m3u8', timelineOriginSeconds: 0 };
  const attachment = mediaAttachmentKey(original);
  expect(mediaAttachmentKey({ url: original.url })).toBe(attachment);
  expect(mediaAttachmentKey({ ...original, url: 'https://media.example/new.m3u8' })).not.toBe(attachment);
  expect(mediaAttachmentKey({ ...original, timelineOriginSeconds: 28.11 })).not.toBe(attachment);
  expect(mediaAttachmentKey(undefined)).toBeUndefined();
});

test('a finite 2h35m title still has media left at the native demuxer EOF of 1m33s', () => {
  expect(earliestMediaEnd(9300)).toBe(9298);
  expect(93).toBeLessThan(earliestMediaEnd(9300)!);
  expect(9299).toBeGreaterThanOrEqual(earliestMediaEnd(9300)!);
  expect(earliestMediaEnd(undefined)).toBeUndefined();
  expect(earliestMediaEnd(Infinity)).toBeUndefined();
});
