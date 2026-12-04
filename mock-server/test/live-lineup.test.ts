import { expect, test } from 'bun:test';
import type { Channel, Page, ServerCapabilities, Tokens } from '../../packages/protocol/types';
import { launchMock } from './launch';

test.each([true, false])('the large lineup fixture supports batching when enabled: %p', async batch => {
  const mock = await launchMock({ VELA_MOCK_GUIDE_SCALE: '1000', VELA_MOCK_LIVE_LINEUP_BATCH: batch ? '1' : '0' });
  try {
    const api = `${mock.url}/vela/v0`;
    const device = { id: 'lineup-test', name: 'Lineup test', platform: 'web', appVersion: '0.1.0' };
    const signIn = await fetch(`${api}/auth/sign-in`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'demo', password: 'vela', device, idempotencyKey: 'lineup-sign-in' }),
    });
    expect(signIn.status).toBe(200);
    const tokens = await signIn.json() as Tokens;
    const headers = { Authorization: `Bearer ${tokens.accessToken}`, 'X-Vela-Device-Id': device.id };
    const { features } = await (await fetch(`${api}/capabilities`, { headers })).json() as ServerCapabilities;
    expect(features.liveLineupBatch).toEqual(batch ? { available: true, maxLimit: 2048 } : undefined);
    const read = async (query: string) => {
      const response = await fetch(`${api}/live/channels?${query}`, { headers });
      expect(response.status).toBe(200);
      return await response.json() as Page<Channel>;
    };
    const legacy = await read('limit=100');
    expect(legacy.items).toHaveLength(100);
    expect(legacy.continuation).toBe('more');
    if (batch) {
      const single = await read('compact=1&limit=2048');
      expect(single.items.slice(0, 100)).toEqual(legacy.items);
      expect(single.items).toHaveLength(1000);
      expect(single.continuation).toBe('exhausted');
    } else {
      const next = await read(`limit=100&cursor=${encodeURIComponent(legacy.nextCursor!)}`);
      expect(next.items[0]?.id).toBe('scale-100');
      expect(next.continuation).toBe('more');
    }
  } finally {
    await mock.stop();
  }
});
