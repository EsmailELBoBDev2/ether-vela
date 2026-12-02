// A finger or a pen on the picture: the page leaves its press to the picture's own tap, which shows
// a hidden chrome or hides a standing one.
import { expect, test } from 'bun:test';
import { pictureTouch, type PagePointer } from '../src/widgets/player/picture-tap';
import { PICTURE_TEST_ID } from '../src/widgets/player/remote-actions';

const element = (testID: string | null) => ({ getAttribute: (name: string) => (name === 'data-testid' ? testID : null) });
const picture = element(PICTURE_TEST_ID);
const pointer = (over: Partial<PagePointer> = {}): PagePointer =>
  ({ type: 'pointerdown', pointerType: 'touch', buttons: 1, target: picture, ...over });

test('a finger or a pen pressed on the picture is the picture’s own tap', () => {
  expect(pictureTouch(pointer())).toBe(true);
  expect(pictureTouch(pointer({ pointerType: 'pen' }))).toBe(true);
  // The finger moving a little before it lifts is still that tap.
  expect(pictureTouch(pointer({ type: 'pointermove' }))).toBe(true);
});

test('a mouse on the picture wakes the chrome as before', () => {
  expect(pictureTouch(pointer({ pointerType: 'mouse' }))).toBe(false);
  expect(pictureTouch(pointer({ pointerType: 'mouse', type: 'pointermove', buttons: 0 }))).toBe(false);
  expect(pictureTouch(pointer({ pointerType: undefined }))).toBe(false);
});

test('a pen that only hovers over the picture wakes the chrome', () => {
  expect(pictureTouch(pointer({ pointerType: 'pen', type: 'pointermove', buttons: 0 }))).toBe(false);
});

test('a finger on a control, or anywhere else on the page, wakes the chrome as before', () => {
  expect(pictureTouch(pointer({ target: element('player-scrub') }))).toBe(false);
  expect(pictureTouch(pointer({ target: element(null) }))).toBe(false);
  expect(pictureTouch(pointer({ target: null }))).toBe(false);
  expect(pictureTouch(pointer({ target: {} }))).toBe(false);
});
