import { expect, test } from 'bun:test';
import { deliveryWatch, heardDelivery } from '@vela/core';
import type { PlayerObservation } from '../../protocol/types';
import { nativeDeliveryObservation } from '../src/widgets/player/session-delivery';

test('native observations replace cache speed only with active bytes of the matching playback generation', () => {
  const report = { state: 'buffering', sourceGeneration: 2, seekGeneration: 1, throughputBps: 800_000 } as PlayerObservation;
  let watch = deliveryWatch();
  const record = (at: number, state: string, bufferAheadSeconds: number) => {
    watch = heardDelivery(watch, { sessionId: 'watch', sourceGeneration: 2, seekGeneration: 1,
      state, bufferAheadSeconds, loadProgress: at * 1500 }, at);
  };
  for (let at = 0; at < 7000; at += 250) record(at, 'loading', 0);
  expect(nativeDeliveryObservation('watch', report, watch, 6750).throughputBps).toBeUndefined();
  for (let at = 7000; at <= 13000; at += 250) record(at, 'playing', 1);
  expect(nativeDeliveryObservation('watch', report, watch, 13000).throughputBps).toBe(12_000_000);
  expect(nativeDeliveryObservation('other-watch', report, watch, 13000).throughputBps).toBeUndefined();
  expect(nativeDeliveryObservation('watch', { ...report, seekGeneration: 2 }, watch, 13000).throughputBps).toBeUndefined();
  record(13250, 'playing', 45);
  expect(nativeDeliveryObservation('watch', report, watch, 13250).throughputBps).toBeUndefined();
});
