// A hero trailer holds the carousel only while it plays: once it ends, fails or reaches its cap,
// that hero is not asked for again until the carousel moves on.
import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { HERO_PLAY_MS, Previews, CARD_DWELL_MS, initialPreviews } from '../src/store/previews';
import { storedPlayerSettings } from '../src/store/player-settings';
import { StateBox } from '../src/store/state';
import type { Session } from '../src/store/session';
import type { ActivePicture } from '@vela/protocol/types';
import type { VelaState } from '../src/store';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

async function settle() { for (let i = 0; i < 20; i++) await Promise.resolve(); }

function harness(activePicture?: ActivePicture) {
  const box = new StateBox({ previews: initialPreviews, home: { value: { rows: [
    { id: 'enabled', previewOnFocus: true, items: [{ id: 'card' }] },
    { id: 'disabled', previewOnFocus: false, items: [{ id: 'card' }] },
  ] } } } as unknown as VelaState);
  const session = { epoch: 1, onReset: () => () => {} } as unknown as Session;
  const previews = new Previews(box, session);
  const asked: string[] = [];
  (previews as unknown as { coordinatorFor(): Promise<unknown> }).coordinatorFor = async () => ({
    request: async (id: string) => { asked.push(id); return { cardId: id, url: `https://trailers.example/${id}.mp4`, expiresAt: Date.now() + 600_000, retryAfterSeconds: 0, activePicture }; },
    cancel: async () => {},
  });
  return { previews, asked, playing: () => box.get().previews.heroId, card: () => box.get().previews };
}

test('a hero preview keeps the server’s active picture', async () => {
  const activePicture = { x: 0.1, y: 0.2, width: 0.8, height: 0.6 };
  const { previews, card } = harness(activePicture);
  previews.setContext({ allowed: true, heroId: 'hero' });
  jest.advanceTimersByTime(10_000);
  await settle();
  expect(card()).toMatchObject({ heroId: 'hero', activePicture });
});

test('a hero whose trailer ended is not asked for again while it stays on show', async () => {
  const { previews, asked, playing } = harness();
  previews.setContext({ allowed: true, heroId: 'top-gun' });
  jest.advanceTimersByTime(3000); await settle();
  expect(playing()).toBe('top-gun');
  previews.heroDone('top-gun');
  expect(playing()).toBe('');
  jest.advanceTimersByTime(60_000); await settle();
  expect(asked).toEqual(['top-gun']);
  expect(playing()).toBe('');
});

test('a hero trailer that never ends stops holding the carousel at the cap', async () => {
  const { previews, playing } = harness();
  previews.setContext({ allowed: true, heroId: 'top-gun' });
  jest.advanceTimersByTime(3000); await settle();
  expect(playing()).toBe('top-gun');
  jest.advanceTimersByTime(HERO_PLAY_MS); await settle();
  expect(playing()).toBe('');
});

test('the next hero plays its trailer, and a hero coming round again plays again', async () => {
  const { previews, asked, playing } = harness();
  previews.setContext({ allowed: true, heroId: 'a' });
  jest.advanceTimersByTime(3000); await settle();
  previews.heroDone('a');
  previews.setContext({ allowed: true, heroId: 'b' });
  jest.advanceTimersByTime(3000); await settle();
  expect(playing()).toBe('b');
  previews.heroDone('b');
  previews.setContext({ allowed: true, heroId: 'a' });
  jest.advanceTimersByTime(3000); await settle();
  expect(asked).toEqual(['a', 'b', 'a']);
  expect(playing()).toBe('a');
});

test('card trailers are on until the viewer turns them off', () => {
  expect(storedPlayerSettings(null).trailerPreviews).toBe(true);
  // Settings saved while trailers were off by default hold that default, not a choice.
  expect(storedPlayerSettings({ trailerPreviews: false, seekBack: 30 }).trailerPreviews).toBe(true);
  const off = storedPlayerSettings({ trailerPreviews: false, trailerPreviewsChosen: true });
  expect(off.trailerPreviews).toBe(false);
  // The choice survives being saved and read again with every other setting.
  expect(storedPlayerSettings(JSON.parse(JSON.stringify(off))).trailerPreviews).toBe(false);
  expect(storedPlayerSettings({ trailerPreviews: true, trailerPreviewsChosen: true }).trailerPreviews).toBe(true);
});

test('card previews require Home to allow them, the device gate, and a preview row', async () => {
  const { previews, asked } = harness();
  const attempt = async (allowed: boolean, cardsAllowed: boolean, row: string) => {
    previews.setContext({ allowed, cardsAllowed, heroId: '' });
    previews.intent('card', row, true);
    jest.advanceTimersByTime(CARD_DWELL_MS);
    await settle();
  };
  await attempt(false, true, 'enabled');
  await attempt(true, false, 'enabled');
  await attempt(true, true, 'disabled');
  expect(asked).toEqual([]);
});

test('leaving cancels the dwell and a new intent must rest for the whole dwell', async () => {
  const { previews, asked, card } = harness();
  previews.setContext({ allowed: true, cardsAllowed: true, heroId: '' });
  previews.intent('card', 'enabled', true);
  jest.advanceTimersByTime(CARD_DWELL_MS - 1);
  previews.intent('card', 'enabled', false);
  jest.advanceTimersByTime(10_000);
  await settle();
  expect(asked).toEqual([]);

  previews.intent('card', 'enabled', true);
  jest.advanceTimersByTime(CARD_DWELL_MS - 1);
  await settle();
  expect(asked).toEqual([]);
  jest.advanceTimersByTime(1);
  await settle();
  expect(asked).toEqual(['card']);
  expect(card()).toMatchObject({ cardId: 'card', rowId: 'enabled' });
  previews.intent('card', 'enabled', false);
  expect(card()).toEqual(initialPreviews);
});

test('disabling card trailers cancels playback and lets the hero play', async () => {
  const { previews, asked, card } = harness();
  previews.setContext({ allowed: true, cardsAllowed: true, heroId: 'hero' });
  previews.intent('card', 'enabled', true);
  jest.advanceTimersByTime(CARD_DWELL_MS);
  await settle();
  previews.setContext({ allowed: true, cardsAllowed: false, heroId: 'hero' });
  expect(card()).toEqual(initialPreviews);
  jest.advanceTimersByTime(3_000);
  await settle();
  expect(asked).toEqual(['card', 'hero']);
});
