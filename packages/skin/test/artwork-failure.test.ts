import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { recordArtworkFailure, resetArtworkFailures, type ArtworkFailures } from '../src/artwork-failure';
import { convertNode, fill, holds, type Test } from '../src/resolve';
import lounge from '@vela/protocol/fixtures/skins/lounge/document';
import { poster as loungePoster } from '@vela/protocol/fixtures/skins/lounge/cards';
import { resolveUi } from '../src/resolve/ui';
import type { Ctx, Env } from '../src/vocabulary';

const present = (binding: string, url: string, not = false): Test => ({
  imageBinding: binding, read: () => url, is: 'set', value: '', not,
});

test('failed artwork runs the same alternate and placeholder conditions as missing artwork', () => {
  const poster = 'poster.jpg';
  const backdrop = 'backdrop.jpg';
  const request = {};
  let state: ArtworkFailures = { request, urls: [] };
  const artwork = {
    owns: (binding: string) => binding === 'card.poster' || binding === 'card.backdrop',
    missing: (_binding: string, url: string) => state.urls.includes(url),
    fail: (_binding: string, url: string) => { state = recordArtworkFailure(state, request, url); },
  };
  const branches = [
    [present('card.poster', poster)],
    [present('card.poster', poster, true), present('card.backdrop', backdrop)],
    [present('card.poster', poster, true), present('card.backdrop', backdrop, true)],
  ];
  const visible = () => branches.map(when => holds(when, { index: 0 }, {} as Env, artwork));

  expect(visible()).toEqual([true, false, false]);
  artwork.fail('card.poster', poster);
  expect(visible()).toEqual([false, true, false]);
  const previous = state;
  artwork.fail('card.poster', poster);
  expect(state).toBe(previous);
  artwork.fail('card.backdrop', backdrop);
  expect(visible()).toEqual([false, false, true]);
});

test('recycling artwork clears failures and ignores errors from the previous request', () => {
  const firstRequest = { url: 'poster.jpg' };
  const first = recordArtworkFailure({ request: firstRequest, urls: [] }, firstRequest, firstRequest.url);
  const second = resetArtworkFailures(first, { url: 'other.jpg' });
  expect(second.urls).toEqual([]);
  const returned = resetArtworkFailures(second, { url: 'poster.jpg' });
  expect(returned.urls).toEqual([]);
  expect(recordArtworkFailure(returned, firstRequest, firstRequest.url)).toBe(returned);
});

test('a placeholder outside the image clip shares the card’s failed artwork', () => {
  const poster = convertNode(loungePoster, {
    doc: lounge, ui: resolveUi(lounge.ui), strings: {}, width: 1920, tv: true, count: 0, unsupported: new Set(),
  });
  if (poster.kind !== 'box') throw new Error('Expected a poster card');
  const frame = poster.children.find(child => child.kind === 'box' && child.imageBindings?.includes('card.poster'));
  if (frame?.kind !== 'box') throw new Error('Expected the artwork frame to track its nested images');
  expect(frame.imageBindings).toEqual(['card.poster', 'card.backdrop']);
  const placeholder = frame.children.find(child => child.kind === 'box' && child.when.some(test => test.imageBinding === 'card.poster' && test.not));
  if (placeholder?.kind !== 'box' || placeholder.children[0]?.kind !== 'text') throw new Error('Expected a named placeholder');
  const ctx = { index: 0, card: { name: 'The Last Observatory', poster: 'poster.jpg', backdrop: 'backdrop.jpg' } } as Ctx;
  const env = {} as Env;
  const artwork = { owns: () => true, missing: () => true, fail: () => {} };
  expect(holds(placeholder.when, ctx, env)).toBe(false);
  expect(holds(placeholder.when, ctx, env, artwork)).toBe(true);
  expect(fill(placeholder.children[0].text, ctx, env)).toBe('The Last Observatory');
});

test('the shared renderer preserves image identity and its empty frame across load failures', () => {
  // Keep the renderer's host and hook stand-ins isolated from the other skin tests.
  const result = Bun.spawnSync([process.execPath, 'test', join(import.meta.dir, 'fixtures/artwork-render.ts')]);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
});
