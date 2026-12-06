import { expect, test } from 'bun:test';
import { plexMarkers } from '../../core/src/adapter/plex/media';
import { jellyfinMarkers } from '../../core/src/adapter/jellyfin/media';
import { upNextStart } from '../src/widgets/player/up-next-model';

test('Up Next waits for the end after credits a Plex or Jellyfin server ends before the end', () => {
  const plex = (start: number, end: number, final?: string) => plexMarkers({ duration: 180_000, Marker: [
    { type: 'credits', startTimeOffset: start * 1000, endTimeOffset: end * 1000, ...(final ? { final } : {}) }] });
  const t = (s: number) => s * 10_000_000;
  const jellyfin = (start: number, end: number) => jellyfinMarkers([{ Type: 'Outro', StartTicks: t(start), EndTicks: t(end) }], 180);
  expect(upNextStart(plex(120, 179), 180)).toBeNull();
  expect(upNextStart(jellyfin(120, 179), 180)).toBeNull();
  expect(upNextStart(plex(150, 180), 180)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart(jellyfin(150, 180), 180)).toEqual({ seconds: 150, source: 'credits' });
  expect(upNextStart(plex(120, 179, '1'), 180)).toEqual({ seconds: 120, source: 'credits' });
});
