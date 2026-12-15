import { expect, test } from 'bun:test';
import { confirmNext } from '../src/widgets/player/next-confirmation';

test('Next needs two presses within three seconds on the same watch and successor', () => {
  const first = confirmNext(null, 'watch:episode-2', 1000);
  expect(first).toEqual({ key: 'watch:episode-2', deadline: 4000 });
  expect(confirmNext(first, 'watch:episode-2', 3999)).toBeNull();
  expect(confirmNext(first, 'watch:episode-2', 4000)).toEqual({ key: 'watch:episode-2', deadline: 7000 });
  expect(confirmNext(first, 'watch:episode-3', 2000)).toEqual({ key: 'watch:episode-3', deadline: 5000 });
  expect(confirmNext(null, 'watch:episode-2', 2200)).toEqual({ key: 'watch:episode-2', deadline: 5200 });
});
