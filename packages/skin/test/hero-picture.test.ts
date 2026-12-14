import { expect, test } from 'bun:test';
import { heroPictureFrame } from '../src/widgets/common/hero-picture';

const picture = { x: 0.1, y: 0.2, width: 0.8, height: 0.6 };

test('a hero trailer waits for both the stage size and the video aspect', () => {
  expect(heroPictureFrame({ width: 0, height: 300 }, 2, picture)).toBeUndefined();
  expect(heroPictureFrame({ width: 500, height: 0 }, 2, picture)).toBeUndefined();
  expect(heroPictureFrame({ width: 500, height: 300 }, 0, picture)).toBeUndefined();
});

test('the picture fills a wide stage, cropping vertically around the active area', () => {
  expect(heroPictureFrame({ width: 800, height: 150 }, 2, picture)).toEqual({
    width: 1000, height: 500, left: -100, top: -175,
  });
});

test('the picture fills a portrait stage, cropping horizontally around the active area', () => {
  expect(heroPictureFrame({ width: 400, height: 600 }, 2, picture)).toEqual({
    width: 2000, height: 1000, left: -800, top: -200,
  });
});
