import { expect, test } from 'bun:test';
import { offlineProgressSuperseded } from '../src/store/downloads';
import type { OfflineProgressEntry } from '../src/adapter/capabilities';

test('an outbox cursor yields to a newer remote view and overrides an unchanged old baseline', () => {
  const progress = {
    observedAt: '2026-12-04T04:00:00Z',
    completed: false,
    baseline: { positionSeconds: 20, played: false },
  } as OfflineProgressEntry;
  const watch = { positionSeconds: 20, played: false, favorite: false, watchlisted: false };
  expect(offlineProgressSuperseded(progress, watch)).toBe(false);
  expect(offlineProgressSuperseded(progress, { ...watch, lastViewedAt: '2026-12-04T04:05:00Z' })).toBe(true);
  expect(offlineProgressSuperseded(progress, { ...watch, positionSeconds: 23 })).toBe(true);
});
