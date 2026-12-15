import { expect, test } from 'bun:test';
import { plexMarkers } from '../../core/src/adapter/plex/media';
import { jellyfinMarkers } from '../../core/src/adapter/jellyfin/media';
import { upNextStart } from '../src/widgets/player/up-next-model';

test('Up Next starts as without credits after credits a Plex or Jellyfin server ends before the end', () => {
  const plex = (start: number, end: number, final?: string) => plexMarkers({ duration: 180_000, Marker: [
    { type: 'credits', startTimeOffset: start * 1000, endTimeOffset: end * 1000, ...(final ? { final } : {}) }] });
  const t = (s: number) => s * 10_000_000;
  const jellyfin = (start: number, end: number) => jellyfinMarkers([{ Type: 'Outro', StartTicks: t(start), EndTicks: t(end) }], 180);
  expect(upNextStart(plex(120, 179), 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart(jellyfin(120, 179), 180, 10)).toEqual({ seconds: 170, source: 'fallback' });
  expect(upNextStart(plex(150, 180), 180, 10)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart(jellyfin(150, 180), 180, 10)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart(plex(120, 179, '1'), 180, 10)).toEqual({ seconds: 120, source: 'credits' });
});

test('an anime episode whose credits end before the next-episode preview gets the card over its last seconds', () => {
  const plex = plexMarkers({ duration: 1_397_688, Marker: [
    { type: 'intro', startTimeOffset: 90_000, endTimeOffset: 179_000 },
    { type: 'credits', startTimeOffset: 1_334_999, endTimeOffset: 1_388_000, final: '0' }] });
  const t = (s: number) => Math.round(s * 10_000_000);
  const jellyfin = jellyfinMarkers([{ Type: 'Intro', StartTicks: t(90), EndTicks: t(179) },
    { Type: 'Outro', StartTicks: t(1301), EndTicks: t(1359) }], 1397.772);
  for (const [markers, duration] of [[plex, 1397.688], [jellyfin, 1397.772]] as const) {
    const start = upNextStart(markers, duration, 10);
    expect(start?.source).toBe('fallback');
    expect(start?.seconds).toBeCloseTo(duration - 10, 6);
  }
});
