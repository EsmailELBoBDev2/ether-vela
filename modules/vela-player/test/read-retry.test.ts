import { test, expect } from 'bun:test';
import { MediaHttpError, ReadRetryBudget, mediaHttpError, mediaRetryAfter, transientReadFailure } from '../web/engine/read-retry';
test('read failures retry without admitting fatal media or authorization errors', () => {
  for (const message of ['MEDIA_ERR_NETWORK', 'PIPELINE_ERROR_READ: FFmpegDemuxer: data source error', 'Playback stalled for 30 seconds', 'HTTP 503']) expect(transientReadFailure(message)).toBe(true);
  for (const message of ['HTTP 401', 'HTTP 403', 'HTTP 404', 'Video decode failed', 'unsupported codec']) expect(transientReadFailure(message, 'network')).toBe(false);
});
test('retry delays and opening time stay within sixty seconds', () => {
  const budget = new ReadRetryBudget('source');
  let now = 0;
  const waits: number[] = [];
  for (let wait; (wait = budget.next(now)) !== null;) { waits.push(wait); now += wait; }
  expect(waits).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000]);
  expect(now).toBe(60000);
  const slow = new ReadRetryBudget('slow');
  expect(slow.next(0)).toBe(1000);
  expect(slow.next(59000)).toBeNull();
});

test('stable playback earns a fresh interruption budget', () => {
  const budget = new ReadRetryBudget('source');
  expect(budget.next(0)).toBe(1000);
  budget.progress(2000);
  budget.progress(12000);
  expect(budget.next(70000)).toBe(1000);
});

test('a media refusal uses Retry-After as a minimum or ends the retry when it exceeds the budget', () => {
  const budget = new ReadRetryBudget('hls');
  expect(budget.next(0, 5000)).toBe(5000);
  expect(budget.next(5000, 0)).toBe(2000);
  expect(budget.next(7000, 54000)).toBeNull();
  expect(new ReadRetryBudget('hls').next(0, Infinity)).toBeNull();
});

test('HLS init and segment failures carry a numeric or HTTP-date Retry-After', () => {
  const now = Date.UTC(2026, 11, 2, 20);
  expect(mediaRetryAfter(' 3 ', now)).toBe(3000);
  expect(mediaRetryAfter('Wed, 02 Dec 2026 20:00:07 GMT', now)).toBe(7000);
  expect(mediaRetryAfter('Wed, 02 Dec 2026 19:00:07 GMT', now)).toBe(0);
  expect(mediaRetryAfter('-3', now)).toBeUndefined();
  expect(transientReadFailure('Media HTTP 429')).toBe(true);
  expect(transientReadFailure('Media HTTP 600', 'network')).toBe(false);
  const refusal = MediaHttpError.from(new Response(null, { status: 429, headers: { 'Retry-After': '4' } }));
  expect(mediaHttpError(new Error('Could not open init', { cause: refusal }))).toMatchObject({ httpStatus: 429, retryAfterMs: 4000 });
});

test('live retries probe every two seconds throughout the bounded window', () => {
  const budget = new ReadRetryBudget('live', true);
  expect(budget.next(0)).toBe(1000);
  for (let now = 1000; now <= 57000; now += 2000) expect(budget.next(now)).toBe(2000);
  expect(budget.next(59000)).toBeNull();
});

test('live 429 and 503 responses can lengthen backoff within the budget', () => {
  for (const status of [429, 503]) {
    const budget = new ReadRetryBudget('live', true);
    const refusal = MediaHttpError.from(new Response(null, { status, headers: { 'Retry-After': '5' } }));
    expect(budget.next(0, refusal.retryAfterMs)).toBe(5000);
    expect(budget.next(5000)).toBe(2000);
    expect(budget.next(56000, refusal.retryAfterMs)).toBeNull();
  }
});
