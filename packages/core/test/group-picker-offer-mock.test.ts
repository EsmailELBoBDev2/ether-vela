import { afterAll, beforeAll, expect, test } from 'bun:test';
import { createVela } from '../src/store';
import type { VelaPlatform } from '../src/store/platform';
import { launchMock, type RunningMock } from '../../../mock-server/test/launch';
import { MemoryStore } from './helpers';

let mock: RunningMock;
const groups = (profileGroups: number) => fetch(`${mock.url}/__admin/faults`, { method: 'POST', body: JSON.stringify({ profileGroups }) });
beforeAll(async () => { mock = await launchMock(); await groups(1); });
afterAll(async () => { await groups(0); await mock?.stop(); });
const device = { id: 'fixture-tv-device-12345', name: 'TV', platform: 'tvos', appVersion: '0.3.12' };
function app() {
  return createVela({ etherOrigin: mock.url, secrets: new MemoryStore(), device, appVersion: '0.3.12', rendererVersion: 17,
    media: { containers: [], videoCodecs: [], audioCodecs: [], subtitleFormats: [], hls: { native: false, fmp4: false, mpegTs: false }, mse: false } as never,
    artWidth: 640 } as VelaPlatform & { rendererVersion: number });
}

test('a fresh sign-in says while it is still reading whether to offer "Who\'s watching?"', async () => {
  // The mock's demo viewer shares a group with another profile.
  const store = app();
  await store.auth.start();
  expect(store.getState().auth.phase).toBe('signed-out');
  const seen: { pending?: boolean; offered: boolean }[] = [];
  const stop = store.subscribe(() => {
    const { groupPickerPending, groupPickerRevision, revision } = store.getState().auth;
    seen.push({ pending: groupPickerPending, offered: groupPickerRevision === revision });
  });
  expect(await store.auth.signIn('demo', 'vela')).toBe(true);
  // Signed in, and the group's profiles are still being read.
  expect(store.getState().auth.phase).toBe('signed-in');
  expect(store.getState().auth.groupPickerPending).toBe(true);
  for (let i = 0; i < 200 && store.getState().auth.groupPickerPending; i++) await new Promise(resolve => setTimeout(resolve, 10));
  stop();
  // The demo viewer's group has another profile: the offer lands together with the end of the read,
  // so nothing in between looks settled with no offer.
  const { groupPickerPending, groupPickerRevision, revision } = store.getState().auth;
  expect(groupPickerPending).toBe(false);
  expect(groupPickerRevision).toBe(revision);
  const settled = seen.findIndex(state => state.pending === false);
  expect(seen[settled]).toEqual({ pending: false, offered: true });
});
