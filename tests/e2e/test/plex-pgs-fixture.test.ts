import { expect, test } from 'bun:test';
import { findPlexPgsFixture, type PlexRequest } from '../specs/plex-pgs-fixture';

test('finds a real English PGS stream in a later page and returns its exact release and track', async () => {
  const calls: string[] = [];
  const request: PlexRequest = async path => {
    calls.push(path);
    if (path === '/library/sections') return { Directory: [{ key: '2', type: 'show' }, { key: '1', type: 'movie' }] };
    if (path.startsWith('/library/sections/1/all?')) {
      const offset = new URL(path, 'http://lab.test').searchParams.get('X-Plex-Container-Start');
      return { totalSize: 3, Metadata: offset === '0'
        ? [{ ratingKey: '11', title: 'A', type: 'movie', duration: 800_000 }]
        : [{ ratingKey: '12', title: 'B', type: 'movie' }, { ratingKey: '13', title: 'C', type: 'movie' }] };
    }
    if (path.startsWith('/library/metadata/11?')) return { Metadata: [{
      ratingKey: '11', title: 'A', type: 'movie', duration: 800_000, Media: [{ Part: [{ id: '1', Stream: [
        { id: '21', streamType: 3, codec: 'srt', languageCode: 'eng' },
        { id: '22', streamType: 3, codec: 'pgs', languageCode: 'fra' },
      ] }] }],
    }] };
    if (path.startsWith('/library/metadata/12,13?')) return { Metadata: [
      { ratingKey: '13', title: 'C', type: 'movie', duration: 800_000, Media: [{ Part: [{ id: '3', Stream: [
        { id: '92', streamType: 3, codec: 'pgs', languageCode: 'eng' },
      ] }] }] },
      { ratingKey: '12', title: 'B', type: 'movie', duration: 800_000, Media: [
        { id: 'one', Part: [{ id: '2' }] },
        { id: 'two', Part: [{ id: '4', Stream: [
          { id: '90', streamType: 3, codec: 'srt', languageCode: 'eng', selected: '1' },
          { id: '91', streamType: '3', codec: 'hdmv_pgs_subtitle', language: 'English' },
        ] }] },
      ] },
    ] };
    throw new Error('unexpected Plex request');
  };

  expect(await findPlexPgsFixture(request, 243_000)).toEqual({
    title: 'B', titleId: '12', versionId: 'two', partId: '4', subtitleId: '91', previousSubtitleId: '90',
  });
  expect(calls).toHaveLength(5);
});

test('reports an exhausted fixture search distinctly from a catalogue error', async () => {
  const empty: PlexRequest = async path => path === '/library/sections'
    ? { Directory: [{ key: '1', type: 'movie' }] } : { totalSize: 0, Metadata: [] };
  await expect(findPlexPgsFixture(empty, 243_000)).rejects.toThrow('no PGS fixture on the lab');
  const failed: PlexRequest = async () => { throw new Error('catalogue unavailable'); };
  await expect(findPlexPgsFixture(failed, 243_000)).rejects.toThrow('catalogue unavailable');
});
