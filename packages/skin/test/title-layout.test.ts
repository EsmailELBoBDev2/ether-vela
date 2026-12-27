import { expect, test } from 'bun:test';
import { titleFrameRoom, titleHeaderFit } from '../src/resolve/vela-base/title-layout';
import { tvPixelScale } from '../src/tv-pixel-scale';

test('title headers use the authored room left inside the sheet', () => {
  for (const size of ['small', 'normal', 'large'] as const) {
    const room = titleFrameRoom(540, tvPixelScale(960, 540, size));
    expect(room).toBe(titleFrameRoom(1080, tvPixelScale(1920, 1080, size)));
  }
  const smallRoom = titleFrameRoom(540, tvPixelScale(960, 540, 'small'));
  const small = titleHeaderFit(smallRoom);
  const normal = titleHeaderFit(titleFrameRoom(540, tvPixelScale(960, 540, 'normal')));
  const large = titleHeaderFit(titleFrameRoom(540, tvPixelScale(960, 540, 'large')));
  expect(small.tight).toBe(false);
  expect(titleHeaderFit(smallRoom, true, true).tight).toBe(false);
  expect(normal.gap).toBeLessThan(small.gap);
  expect(normal.lines).toBe(3);
  expect(large.lines).toBe(2);
  expect(large.titleSize).toBe(small.titleSize);
});

test('the title header gives up space, then two synopsis lines, then title height', () => {
  const airy = titleHeaderFit(680);
  const snug = titleHeaderFit(540);
  const twoLines = titleHeaderFit(500);
  const oneLine = titleHeaderFit(470);
  const short = titleHeaderFit(425);
  expect(airy.top).toBeGreaterThan(snug.top);
  expect([airy.lines, snug.lines, twoLines.lines, oneLine.lines, short.lines]).toEqual([3, 3, 2, 1, 1]);
  expect(oneLine.titleSize).toBe(airy.titleSize);
  expect(short.titleSize).toBeLessThan(oneLine.titleSize);
});

test('logos and episode context leave less room for the synopsis', () => {
  const nameOnly = titleHeaderFit(540);
  const logo = titleHeaderFit(540, true);
  const episode = titleHeaderFit(540, true, true);
  expect(logo.lines).toBeLessThan(nameOnly.lines);
  expect(episode.lines).toBeLessThan(logo.lines);
});

test('a name too long for one line takes two smaller lines and still leaves room below', () => {
  const name = 'The Fast and the Furious: Tokyo Drift';
  const [normal, large] = (['normal', 'large'] as const).map(size =>
    titleHeaderFit(titleFrameRoom(1080, tvPixelScale(1920, 1080, size)), false, false, name));
  expect([normal!.nameLines, large!.nameLines]).toEqual([2, 2]);
  expect(large!.titleSize).toBeLessThan(normal!.titleSize);
  expect(normal!.titleSize).toBeLessThan(84);
  expect([normal!.lines, large!.lines]).toEqual([3, 2]);
  expect(titleHeaderFit(599, true, false, name).nameLines).toBe(1);
  expect(titleHeaderFit(599, false, false, 'Fast & Furious')).toEqual(titleHeaderFit(599));
});
