import { expect, test } from 'bun:test';
import type { Session } from '../src/store/session';
import { PlaybackTelemetry } from '../src/store/playback/telemetry';
import type { Ack, PlayerObservation } from '../src/wire';

test('an ending observation is visible in flight and triggers a read only after acknowledgement', async () => {
  const reads: string[] = [];
  let resolve!: (ack: Ack) => void;
  const reply = new Promise<Ack>(done => { resolve = done; });
  const adapter = { reportObservation: () => reply };
  const session = { ready: async () => ({ adapter }) } as unknown as Session;
  const telemetry = new PlaybackTelemetry(session, () => null, () => undefined, id => reads.push(id));
  const observation = { state: 'ended', positionSeconds: 90 } as PlayerObservation;
  const sent = telemetry.report('s1', observation);
  const pending = telemetry.pending;

  expect(telemetry.position('s1')).toEqual({ sessionId: 's1', seconds: 90, ended: true });
  expect(telemetry.position('s2')).toBeUndefined();
  expect(reads).toEqual([]);
  resolve({ accepted: true });
  expect(await pending).toEqual({ accepted: true });
  expect(await sent).toEqual({ accepted: true });
  expect(reads).toEqual(['s1']);
});
