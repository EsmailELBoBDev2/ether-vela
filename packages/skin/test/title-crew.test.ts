import { expect, test } from 'bun:test';
import { detailModel } from '@vela/core';
import { detail } from '@vela/protocol/fixtures/catalogue';
import type { TitleDetail } from '@vela/protocol/types';
import { accessor, collection, type Env } from '../src/vocabulary';

const context = { index: 0 };
const envFor = (crew: TitleDetail['crew'], supportsPeople = true) => ({
  detail: detailModel({ ...detail('title-1-1')!, crew }, undefined, undefined, false, false, supportsPeople),
}) as Env;
const cards = (env: Env) => collection('detail.crewCards', context, env, 20).map(item => item.person?.id);
const read = (key: string, env: Env) => accessor(key)!(context, env);

test('crew cards group directors, writers and other crew in stable server order', () => {
  const env = envFor([
    { id: 'editor', name: 'Jan', role: 'Editor' },
    { id: 'writer-z', name: 'Zoe', role: 'Writer' },
    { id: 'director-z', name: 'Zia', role: 'Director' },
    { id: 'composer', name: 'Cai', role: 'Composer' },
    { id: 'director-a', name: 'Ari', role: 'Director' },
    { id: 'writer-a', name: 'Ada', role: 'Screenplay' },
  ]);
  expect(cards(env)).toEqual(['director-z', 'director-a', 'writer-z', 'writer-a', 'editor', 'composer']);
  expect(read('detail.hasCrewCards', env)).toBe('true');
  expect(read('detail.unlinkedCrewLine', env)).toBe('');
});

test('only unidentified crew fall back to text and unavailable person pages get no cards', () => {
  const unlinked = { name: 'Jan Doe', role: 'Editor' };
  const linked = { id: 'director', name: 'Ari Doe', role: 'Director' };
  const legacy = envFor([unlinked], false);
  expect(read('detail.hasCrew', legacy)).toBe('true');
  expect(read('detail.hasCrewCards', legacy)).toBe('false');
  expect(cards(legacy)).toEqual([]);
  expect(read('detail.unlinkedCrewLine', legacy)).toBe('Jan Doe (Editor)');

  const mixed = envFor([unlinked, linked]);
  expect(cards(mixed)).toEqual(['director']);
  expect(read('detail.unlinkedCrewLine', mixed)).toBe('Jan Doe (Editor)');

  const unsupported = envFor([linked], false);
  expect(cards(unsupported)).toEqual([]);
  expect(read('detail.hasCrew', unsupported)).toBe('false');
  expect(read('detail.unlinkedCrewLine', unsupported)).toBe('');
});
