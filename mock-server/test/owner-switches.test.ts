import { expect, test } from 'bun:test';
import type { ServerCapabilities } from '../../packages/protocol/types';
import { launchMock } from './launch';

test('owner switches honor startup flags and invalidate cached capabilities on change', async () => {
  const mock = await launchMock({ VELA_MOCK_FAVORITES: '0', VELA_MOCK_PLAYLISTS: '0', VELA_MOCK_FAVORITES_LIST: '1' });
  try {
    const url = mock.url + '/vela/v0/capabilities';
    const initial = await fetch(url);
    const { revision, features } = await initial.json() as ServerCapabilities;
    expect(revision).toBe(0);
    expect(features.favorites).toEqual({ available: false, reason: 'disabled_by_owner' });
    expect(features.playlists).toEqual({ available: false, reason: 'disabled_by_owner' });
    expect(features.favoritesList?.available).toBe(true);

    const headers = { 'If-None-Match': initial.headers.get('ETag')! };
    expect((await fetch(url, { headers })).status).toBe(304);
    const toggle = () => fetch(mock.url + '/__admin/owner-switches', {
      method: 'POST', body: JSON.stringify({ favorites: true, playlists: true }),
    });
    expect(await (await toggle()).json()).toEqual({ revision: 1, favorites: true, playlists: true });
    expect(await (await toggle()).json()).toEqual({ revision: 1, favorites: true, playlists: true });
    const changed = await fetch(url, { headers });
    expect(changed.status).toBe(200);
    expect(await changed.json()).toMatchObject({ revision: 1, features: {
      favorites: { available: true }, playlists: { available: true }, favoritesList: { available: true },
    } });
  } finally {
    await mock.stop();
  }
});
