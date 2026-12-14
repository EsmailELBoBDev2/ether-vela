import { expect, test } from 'bun:test';
import { VelaError } from '../src/adapter/errors';

import type { Interactions } from '../src/adapter/capabilities';
import { Receipts } from '../src/store/receipts';
import type { Session } from '../src/store/session';
import type { Interaction } from '../src/wire';

function fixture(first: Interactions['sendInteractions']) {
  let reset = () => {};
  let adapter = { sendInteractions: first };
  let key = 0;
  const receipts = new Receipts({
    onReset(callback: () => void) { reset = callback; },
    key: () => String(++key),
    ready: async () => ({ adapter }),
  } as unknown as Session);
  return {
    receipts,
    switchViewer(sendInteractions: Interactions['sendInteractions']) {
      adapter = { sendInteractions };
      reset();
    },
  };
}

test('a selection queued while another batch is sending drains on the same flight', async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sent: string[] = [];
  const { receipts } = fixture(async request => {
    sent.push(...request.interactions.map(event => event.receiptToken));
    started.resolve();
    await release.promise;
    return { accepted: true };
  });
  const a = receipts.record('A', 'selected');
  await started.promise;
  const b = receipts.record('B', 'selected');
  await Promise.resolve();
  release.resolve();
  expect(await Promise.all([a, b])).toEqual([true, true]);
  expect(sent).toEqual(['A', 'B']);
});

test('impressions and selections are unique for the viewer session, including after flush', async () => {
  const original: Interaction[] = [];
  const next: Interaction[] = [];
  const { receipts, switchViewer } = fixture(async request => {
    original.push(...request.interactions);
    return { accepted: true };
  });
  await receipts.record('card', 'visible');
  await receipts.flush();
  await receipts.record('card', 'visible');
  await receipts.record('card', 'selected');
  await receipts.record('card', 'selected');
  await receipts.flush();
  const oldReport = receipts.reportVisible;
  const inFlight = receipts.record('stale', 'visible');
  switchViewer(async request => {
    next.push(...request.interactions);
    return { accepted: true };
  });
  oldReport('old-mounted-card', 600);
  await inFlight;
  await receipts.record('card', 'visible');
  await receipts.flush();
  expect(original.map(event => [event.receiptToken, event.kind])).toEqual([['card', 'visible'], ['card', 'selected']]);
  expect(next.map(event => [event.receiptToken, event.kind])).toEqual([['card', 'visible']]);
});

test('switching viewers aborts an old drain before its queued selections can send', async () => {
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const sent: string[] = [];
  const { receipts, switchViewer } = fixture(async (request, options) => {
    sent.push(...request.interactions.map(event => event.receiptToken));
    started.resolve();
    await release.promise;
    expect(options?.signal?.aborted).toBe(true);
    return { accepted: true };
  });
  const a = receipts.record('old-A', 'selected');
  await started.promise;
  const b = receipts.record('old-B', 'selected');
  switchViewer(async request => {
    sent.push(...request.interactions.map(event => event.receiptToken));
    return { accepted: true };
  });
  release.resolve();
  expect(await Promise.all([a, b])).toEqual([false, false]);
  expect(await receipts.record('new-A', 'selected')).toBe(true);
  expect(sent).toEqual(['old-A', 'new-A']);
});

test('an invalid impression does not strand a valid selection in the batch', async () => {
  const delivered: string[] = [];
  const { receipts } = fixture(async request => {
    for (const event of request.interactions) {
      if (event.receiptToken === 'stale') {
        throw new VelaError({ class: 'request', code: 'invalid_receipt', message: 'Invalid receipt', retry: { allowed: false } }, 400);
      }
      delivered.push(event.receiptToken);
    }
    return { accepted: true };
  });
  await receipts.record('stale', 'visible');
  await receipts.record('card', 'selected');
  expect(delivered).toEqual(['card']);
});
