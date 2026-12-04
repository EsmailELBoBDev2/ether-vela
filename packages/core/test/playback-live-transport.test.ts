import { expect, test } from 'bun:test';
import { LiveTransport } from '../src/store/playback/live-transport';
import type { PlaybackPlan, SessionCommand } from '../src/wire';

test('a queued live seek uses the generations published by the retune', async () => {
  let plan = { sessionId: 'live', sourceGeneration: 2, seekGeneration: 1, live: {} } as PlaybackPlan;
  const sent: SessionCommand[] = [];
  let accept!: (result: boolean) => void;
  const firstReply = new Promise<boolean>(resolve => { accept = resolve; });
  const transport = new LiveTransport(() => plan, () => String(sent.length + 1), (_id, command) => {
    sent.push(command);
    return command.kind === 'goLive' ? firstReply : Promise.resolve(true);
  });

  const goLive = transport.send('live', { kind: 'goLive' });
  const seek = transport.send('live', { kind: 'seek', positionSeconds: 19 });
  await Promise.resolve();
  expect(sent.map(command => command.kind)).toEqual(['goLive']);
  expect(transport.retuning('live')).toBe(firstReply);
  expect(transport.retuning('previous')).toBeUndefined();

  plan = { ...plan, sourceGeneration: 4, seekGeneration: 2 };
  accept(true);
  expect(await goLive).toBe(true);
  expect(await seek).toBe(true);
  expect(sent[1]).toEqual({
    kind: 'seek', positionSeconds: 19, sourceGeneration: 4, seekGeneration: 2, idempotencyKey: '2',
  });
  expect(transport.retuning('live')).toBeUndefined();
  expect(await transport.send('previous', { kind: 'pause' })).toBe(false);
  expect(sent).toHaveLength(2);
});
