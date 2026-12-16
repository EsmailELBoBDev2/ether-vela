import { expect, test } from 'bun:test';
import type { EventStream } from '../src/adapter/capabilities';
import type { ServerAdapter } from '../src/adapter';
import { followSession } from '../src/protocol/events';
import { readEvents } from '../src/protocol/sse';
import type { PlaybackPlan, SessionSnapshot } from '../src/wire';

test('replayed plans are delivered once while same-revision plans and snapshots still arrive', async () => {
  const sessionId = 'session';
  const initial: PlaybackPlan = {
    sessionId, revision: 1, sourceGeneration: 1, seekGeneration: 0, state: 'ready',
    positionSeconds: 0, paths: [], selectedPathId: '', audioTracks: [], subtitleTracks: [],
    selectedSubtitleTrackId: null, chapters: [], fallback: { state: 'unsupported' },
  };
  const snapshot: SessionSnapshot = { revision: 1, cursor: '1', plan: initial, publishedRanges: [] };
  const plan = { type: 'plan', sessionId, revision: 2, cursor: '2', plan: { ...initial, revision: 2 } };
  const alternate = { ...plan, cursor: '3' };
  const refresh = {
    type: 'snapshot', sessionId, revision: 2, cursor: '2',
    snapshot: { ...snapshot, revision: 2, cursor: '2', plan: plan.plan,
      publishedRanges: [{ startSeconds: 20, endSeconds: 30 }] },
  };
  const api = {
    sessionSnapshot: async () => snapshot,
    streamSession: async (_id, cursor, accept) => {
      expect(cursor).toBe('1');
      const stream = [plan, plan, alternate, refresh, plan, alternate]
        .map(value => `id: ${value.cursor}\nevent: ${value.type}\ndata: ${JSON.stringify(value)}\n\n`).join('');
      await readEvents(new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } }), accept);
    },
  } satisfies Pick<ServerAdapter, 'sessionSnapshot'> & Pick<EventStream, 'streamSession'>;
  const seen: number[] = [];
  const ranges: SessionSnapshot['publishedRanges'][] = [];
  await followSession(api as unknown as ServerAdapter & EventStream, plan => plan, sessionId, plan => seen.push(plan.revision),
    undefined, undefined, undefined, snapshot => ranges.push(snapshot.publishedRanges));
  expect(seen).toEqual([1, 2, 2, 2]);
  expect(ranges).toEqual([[], [{ startSeconds: 20, endSeconds: 30 }]]);
});
