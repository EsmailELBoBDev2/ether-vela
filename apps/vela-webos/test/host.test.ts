import { expect, test } from 'bun:test';
import { mapKeyboardKey } from '../../../packages/skin/src/widgets/disc/keys';
import { remoteKey } from '../remote';

test('translates LG remote codes into shared web key names', () => {
  expect([461, 403, 404, 405, 406, 415, 19, 413, 417, 412].map(remoteKey)).toEqual([
    'Escape', 'ColorF0Red', 'ColorF1Green', 'ColorF2Yellow', 'ColorF3Blue',
    'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind',
  ]);
  expect([461, 403, 404, 405, 406, 415, 19, 413, 417, 412].map(code => mapKeyboardKey(remoteKey(code)!)))
    .toEqual(['back', 'red', 'green', 'yellow', 'blue', 'play', 'pause', 'stop', 'next', 'previous']);
  expect([37, 38, 39, 40, 13, 65, 0].map(remoteKey)).toEqual(Array(7).fill(undefined));
});
