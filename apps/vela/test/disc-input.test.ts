import { expect, test } from 'bun:test';
import { discFrame, discPointer, discPressPoint, discRemotePosition } from '../src/disc/input';

test('pointer coordinates are relative to the fitted stream picture', () => {
  const frame = discFrame({ width: 1000, height: 800 }, { width: 1920, height: 1080 });
  expect(frame).toEqual({ width: 1000, height: 562.5, left: 0, top: 118.75 });
  expect(discPointer(250, 281.25, frame)).toEqual({ x: 0.25, y: 0.5 });
  expect(discPointer(1000, 562.5, frame)).toEqual({ x: 1, y: 1 });
  expect(discPointer(500, -1, frame)).toBeUndefined();
});

test('the touch pad uses the letterbox when it can and stays clear of the disc navigation row otherwise', () => {
  const insets = { top: 24, right: 42, bottom: 20 };
  expect(discRemotePosition(200, insets)).toEqual({
    back: { top: 36, right: 54 }, pad: { bottom: 40, alignSelf: 'center' }, overlapsPicture: false,
  });
  expect(discRemotePosition(100, insets)).toEqual({
    back: { top: 36, right: 54 }, pad: { top: 88, right: 54 }, overlapsPicture: true,
  });
  expect(discRemotePosition(0, insets).pad).toEqual({ top: 88, right: 54 });
});

test('native taps and browser clicks are normalized against the same fitted picture', () => {
  const frame = discFrame({ width: 844, height: 390 }, { width: 692, height: 390 });
  expect(discPressPoint({ locationX: 277, locationY: 340 }, frame))
    .toEqual(discPressPoint({ offsetX: 277, offsetY: 340 }, frame));
  expect(discPressPoint({ locationX: 0, locationY: 0 }, frame)).toEqual({ x: 0, y: 0 });
  expect(discPressPoint({ locationX: 693, locationY: 390 }, frame)).toBeUndefined();
  expect(discPressPoint({}, frame)).toBeUndefined();
});
