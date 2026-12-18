import { afterEach, expect, test } from 'bun:test';
import { PendingTitles } from '../src/store/pending';

const real = globalThis.setTimeout;
afterEach(() => { globalThis.setTimeout = real; });

test('the default scheduler calls setTimeout unbound, as browsers require', () => {
  const receivers: unknown[] = [];
  // Browsers throw "Illegal invocation" when setTimeout is called as a method of another object.
  globalThis.setTimeout = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    receivers.push(this);
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return real(...args);
  } as typeof setTimeout;
  const pending = new PendingTitles(() => {});
  const release = pending.view('t');
  expect(() => pending.answered('t', { pending: ['related'], refreshAfterMs: 60_000 })).not.toThrow();
  expect(receivers).toHaveLength(1);
  release();
});
