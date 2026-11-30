import { measuredThroughput, type DeliveryWatch } from '@vela/core';
import type { PlayerObservation } from '../../../../protocol/types';

/** Pass on current, active receive samples. Native cache speed can reflect pacing or an idle cache. */
export function nativeDeliveryObservation(sessionId: string, observation: PlayerObservation, watch: DeliveryWatch, now: number): PlayerObservation {
  const { throughputBps: _cacheSpeed, ...report } = observation;
  if ((report.state !== 'playing' && report.state !== 'buffering')
    || watch.key !== `${sessionId}:${report.sourceGeneration}:${report.seekGeneration}`) return report;
  const bps = measuredThroughput(watch, now);
  return bps === null ? report : { ...report, throughputBps: bps };
}
