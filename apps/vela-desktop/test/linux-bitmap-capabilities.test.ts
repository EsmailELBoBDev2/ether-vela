import { expect, test } from 'bun:test';
import { capabilities } from '../linux/host.js';

test('Linux advertises embedded PGS for its original-file mpv path', async () => {
  const caps = await capabilities();
  expect(caps.originalPlayback.demuxContainers).toContain('mkv');
  expect(caps.subtitleFormats).toContain('pgs');
  expect(caps.imageSubtitleWindowFormats).toEqual([]);
});
