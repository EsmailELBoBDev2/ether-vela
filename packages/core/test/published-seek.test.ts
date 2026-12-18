import { expect, test } from 'bun:test';
import { VelaError } from '../src/adapter/errors';
import { publicationOf, PublishedSeekFence, publishedSeekCovers, sendPublishedSeek } from '../src/store/published-seek';
import type { PlaybackPlan, PlayerObservation, SessionCommand, SessionSnapshot } from '../src/wire';

type Seek = Extract<SessionCommand, { kind: 'seek' }>;

const plan = { sessionId: 's', sourceGeneration: 4, seekGeneration: 3, selectedPathId: 'hls',
  positionSeconds: 20, publishedSeek: true } as PlaybackPlan;
const snapshot = { plan, cursor: '2', revision: 1,
  publishedRanges: [{ startSeconds: 30, endSeconds: 55 }] } satisfies SessionSnapshot;
const coverage = publicationOf(snapshot);
const seek = { kind: 'seek', positionSeconds: 42, sourceGeneration: 4, seekGeneration: 3, idempotencyKey: 'first' } as const;

test('published coverage applies to the active path and generations, with an exclusive end', () => {
  expect(publishedSeekCovers(coverage, plan, seek)).toBe(true);
  expect(publishedSeekCovers(coverage, plan, { ...seek, positionSeconds: 55 })).toBe(false);
  expect(publishedSeekCovers(coverage, { ...plan, publishedSeek: undefined }, seek)).toBe(false);
  expect(publishedSeekCovers(coverage, { ...plan, selectedPathId: 'other' }, seek)).toBe(false);
  expect(publishedSeekCovers(coverage, { ...plan, seekGeneration: 4 }, { ...seek, seekGeneration: 4 })).toBe(false);
});

test('observations wait during the request and landing, and pre-seek sequences stay fenced', () => {
  const observation: PlayerObservation = { sourceGeneration: seek.sourceGeneration, seekGeneration: seek.seekGeneration,
    idempotencyKey: 'observation', observedAt: new Date(0).toISOString(), playableRanges: [],
    state: 'playing', selectedPathId: plan.selectedPathId, sequence: 18, positionSeconds: 20 };
  const fence = new PublishedSeekFence(plan, 17);
  expect(fence.holds(observation)).toBe(true);
  fence.position = 42;
  expect(fence.holds(observation)).toBe(true);
  expect(fence.holds({ ...observation, state: 'buffering' })).toBe(true);
  expect(fence.holds({ ...observation, positionSeconds: 42, state: 'buffering' })).toBe(false);
  expect(fence.holds({ ...observation, positionSeconds: 42, state: 'paused' })).toBe(false);
  fence.position = 100;
  fence.commandId = 9;
  const clamped = { ...observation, positionSeconds: 96 };
  expect(fence.holds(clamped)).toBe(true);
  expect(fence.holds(clamped, 8)).toBe(true);
  expect(fence.holds({ ...clamped, sequence: 17 }, 9)).toBe(true);
  expect(fence.holds({ ...clamped, state: 'buffering' }, 9)).toBe(true);
  expect(fence.holds(clamped, 9)).toBe(false);
  fence.landed = true;
  expect(fence.holds({ ...observation, sequence: 17 })).toBe(true);
  expect(fence.holds(observation)).toBe(false);
});

test('coverage eviction retries an ordinary seek with a new key and only while wanted', async () => {
  const fence = new PublishedSeekFence(plan, 17);
  const evicted = new VelaError({ class: 'conflict', code: 'seek_range_unavailable', message: 'Evicted',
    retry: { allowed: false } }, 409);
  const retained = async (request: Seek) => {
    expect(request).toEqual({ ...seek, reusePublishedOutput: { throughObservationSequence: 17 } });
    throw evicted;
  };
  let ordinaryCalls = 0;
  const ordinary = async (request: Seek, stale?: VelaError) => {
    ordinaryCalls++;
    expect(request).toEqual({ ...seek, idempotencyKey: 'second' });
    expect(stale).toBeUndefined();
    return { ...plan, seekGeneration: 4 };
  };
  expect(await sendPublishedSeek(seek, fence, retained, ordinary, () => 'second', () => true)).toMatchObject({
    reused: false, plan: { seekGeneration: 4 },
  });
  await expect(sendPublishedSeek(seek, fence, retained, ordinary, () => 'second', () => false)).rejects.toBe(evicted);
  expect(ordinaryCalls).toBe(1);
});

test('a generation conflict enters the existing stale seek policy', async () => {
  const stale = new VelaError({ class: 'conflict', code: 'stale_generation', message: 'Stale',
    retry: { allowed: false }, currentGenerations: { sourceGeneration: 4, seekGeneration: 4 } }, 409);
  await sendPublishedSeek(seek, new PublishedSeekFence(plan, 0), async request => {
    expect(request.reusePublishedOutput?.throughObservationSequence).toBe(0);
    throw stale;
  }, async (request, error) => {
    expect(request.reusePublishedOutput).toBeUndefined();
    expect(error).toBe(stale);
    return plan;
  }, () => 'ordinary', () => true);
});
