import { expect, test } from 'bun:test';
import type { PlaybackPlan } from '@vela/protocol/types';
import { events, publish, type Session } from '../sessions';

test('the session event stream opens immediately at the current cursor', async () => {
  const session: Session = {
    owner: 'viewer', mediaToken: 'media',
    plan: { sessionId: 'session', state: 'ready', revision: 1 } as PlaybackPlan,
    history: [], listeners: new Map(), sequence: 0, expires: Infinity,
  };
  const server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: request => events(session, request, () => true) });
  const scope = new AbortController();
  try {
    const response = await fetch(new URL('/?cursor=1', server.url), {
      signal: AbortSignal.any([scope.signal, AbortSignal.timeout(2_000)]),
    });
    expect(response.status).toBe(200);
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    expect(decoder.decode((await reader.read()).value)).toBe(': open\n\n');
    publish(session);
    expect(decoder.decode((await reader.read()).value)).toStartWith('id: 2\nevent: plan\n');
  } finally {
    scope.abort();
    server.stop(true);
  }
});
