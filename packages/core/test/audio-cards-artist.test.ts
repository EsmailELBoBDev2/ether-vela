// Playing an artist card (the music search's Top result, a menu's Play) plays tracks: its popular
// tracks when the server has them, as the artist page's Play does, else its albums' tracks.
import { expect, test } from 'bun:test';
import { audioCardsOf } from '../src/audio/cards';
import { childrenKey } from '../src/plugin-levels';

const track = (id: string, index = 0) => ({ id, name: id, kind: 'title', media: { role: 'track', audio: true, index } });
const album = (id: string) => ({ id, name: id, kind: 'title', media: { role: 'album', childCount: 2 } });
const artist = { id: 'artist', name: 'Bob Marley & The Wailers', kind: 'title', media: { role: 'artist', childCount: 2 } };

function fakeStore(related: unknown[] | undefined, children: Record<string, unknown[]>) {
  const state = { related: {} as Record<string, unknown>, children: {} as Record<string, unknown> };
  const asked: string[] = [];
  return {
    asked,
    store: {
      getState: () => state,
      subscribe: () => () => undefined,
      catalogue: { related: async (id: string) => { asked.push(`related:${id}`); state.related[id] = { load: 'ready', value: related ?? [] }; } },
      media: { children: async (id: string) => { asked.push(`children:${id}`); state.children[childrenKey(id)] = { load: 'ready', value: { items: children[id] ?? [] } }; } },
    } as never,
  };
}

test("an artist plays its popular tracks, the artist page's own Play queue", async () => {
  const { store, asked } = fakeStore([{ id: 'artist:top', items: [track('one'), track('two')] }, { id: 'artist:related', items: [] }], {});
  expect((await audioCardsOf(store, artist as never)).map(card => card.id)).toEqual(['one', 'two']);
  expect(asked).toEqual(['related:artist']);
});

test('an artist without popular tracks plays its albums, each in track order', async () => {
  const { store } = fakeStore([], { artist: [album('a1'), album('a2')], a1: [track('a1-2', 2), track('a1-1', 1)], a2: [track('a2-1', 1)] });
  expect((await audioCardsOf(store, artist as never)).map(card => card.id)).toEqual(['a1-1', 'a1-2', 'a2-1']);
});

test('an artist with nothing playable yields an empty queue rather than throwing', async () => {
  const { store } = fakeStore(undefined, {});
  expect(await audioCardsOf(store, artist as never)).toEqual([]);
});
