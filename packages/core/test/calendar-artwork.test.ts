import { expect, test } from 'bun:test';
import { calendarArtwork } from '../src/discovery/calendar-artwork';
import type { ArtworkRef } from '../src/wire';

const images = { origin: 'https://ether.example', fitProxyWidth: true };
const box = { width: 200, height: 100, pixelRatio: 2, artWidth: 2880 };
const ref = (kind: ArtworkRef['kind'], width: number, height: number): ArtworkRef => ({
  id: kind, kind, tag: '', sizes: [{ width, height, url: `/vela/v0/images/${kind}?h=${height}&w=${width}` }],
});

test('a poster-only event requests enough pixels for the card at its device density', () => {
  const poster = ref('poster', 500, 750);
  expect(calendarArtwork([poster], images, box)).toBe(images.origin + '/vela/v0/images/poster?h=750&w=400');
  expect(calendarArtwork([poster], images, { ...box, pixelRatio: 1 })).toEndWith('&w=200');
  expect(calendarArtwork([poster], images, { ...box, artWidth: 320 })).toEndWith('&w=320');
  expect(calendarArtwork([poster], images, { ...box, width: 280 })).toEndWith('&w=500');
});

test('a compact crop requests enough source rows and prefers the best title-art aspect', () => {
  const poster = ref('poster', 500, 750);
  const backdrop = ref('backdrop', 1280, 720);
  const compact = { ...box, width: 25, height: 25 };
  expect(calendarArtwork([backdrop], images, compact)).toEndWith('/backdrop?h=720&w=89');
  expect(calendarArtwork([poster, backdrop], images, { ...compact, height: 32 })).toEndWith('/poster?h=750&w=50');
});

test('adequate title art wins over thumbs and stills, with a usable fallback', () => {
  const thumb = ref('thumb', 160, 90);
  const still = ref('still', 640, 360);
  const backdrop = ref('backdrop', 1280, 720);
  expect(calendarArtwork([thumb, still, backdrop], images, box)).toEndWith('/backdrop?h=720&w=400');
  expect(calendarArtwork([thumb, still], images, box)).toEndWith('/still?h=360&w=400');
  expect(calendarArtwork([thumb], images, box)).toEndWith('/thumb?h=90&w=160');
  expect(calendarArtwork([ref('logo', 500, 200)], images, box)).toBeUndefined();
});
