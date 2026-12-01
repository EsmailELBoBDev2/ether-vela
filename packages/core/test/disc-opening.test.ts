import { expect, test } from 'bun:test';
import type { DiscSession } from '../src/wire';
import type { Session } from '../src/store/session';
import type { VelaState } from '../src/store';
import { VelaError } from '../src/adapter/errors';
import { Disc, initialDisc } from '../src/store/disc';
import { StateBox } from '../src/store/state';

const dvd: DiscSession = { id: 'dvd-session', titleId: 'movie', format: 'dvd', revision: 1,
  state: { mode: 'scene', scene: { id: 'dvd-top', width: 720, height: 480, aspect: '4:3', overlay: false, layers: [], buttons: [] } } };

function harness(openDiscSession: () => Promise<DiscSession>) {
  const deleted: string[] = [];
  const connection = { record: { origin: 'https://example.test' }, adapter: {
    openDiscSession,
    closeDiscSession: async (id: string) => { deleted.push(id); },
    discSessionState: (_id: string, _revision: number, signal: AbortSignal) => new Promise<never>((_, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })),
    discSessionInput: async () => dvd,
  } };
  const session = {
    onReset() {}, selected: () => connection, ready: async () => connection, knowFeatures: async () => {},
    features: { discMenus: { version: 1, available: true, formats: ['dvd'] } }, key: () => 'key',
  };
  const box = new StateBox({ disc: initialDisc } as VelaState);
  const disc = new Disc(box, session as unknown as Session);
  return { box, deleted, disc, open: () => disc.open('movie', { start: 'topMenu', versionId: 'dvd-version' }) };
}

test('cancelling a cold open drops the waiting state and deletes the late session', async () => {
  const pending = Promise.withResolvers<DiscSession>();
  const requested = Promise.withResolvers<void>();
  const h = harness(() => { requested.resolve(); return pending.promise; });
  const opening = h.open();
  await requested.promise;
  expect(h.box.get().disc.status).toBe('starting');
  const cleanup = h.disc.close();
  expect(h.box.get().disc).toEqual(initialDisc);
  expect(h.deleted).toEqual([]);
  pending.resolve(dvd);
  await Promise.all([opening, cleanup]);
  expect(h.deleted).toEqual(['dvd-session']);
  expect(h.box.get().disc).toEqual(initialDisc);
});

test.each([
  [new DOMException('signal is aborted without reason', 'AbortError'), 'The disc took too long to open. Try again.'],
  [new Error('signal is aborted without reason'), 'The disc took too long to open. Try again.'],
  [new Error('unexpected internal path'), 'The disc menu could not be opened. Try again.'],
  [new VelaError({ class: 'source', code: 'disc_timeout', message: 'internal', retry: { allowed: false } }, 504),
    'The disc took too long to open. Try again.'],
])('disc opening errors use viewer copy, then a retry can open a session', async (failure, error) => {
  let attempt = 0;
  const h = harness(async () => {
    if (++attempt === 1) throw failure;
    return dvd;
  });
  await h.open();
  expect(h.box.get().disc).toEqual({ status: 'error', error });
  try {
    await h.open();
    expect(h.box.get().disc).toMatchObject({ status: 'active', session: dvd });
  } finally {
    await h.disc.close();
  }
});
