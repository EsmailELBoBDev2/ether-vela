import { expect, test } from 'bun:test';
import { PlaybackTrackMemory } from '../src/store/playback/track-memory';
import type { Connection } from '../src/adapter/connection';
import type { VelaState } from '../src/store';
import type { PlaybackPlan, TitleDetail } from '../src/wire';

test('a delayed episode lookup remembers subtitle Off for the original viewer only', async () => {
  let resolve!: (detail: TitleDetail) => void;
  const detail = new Promise<TitleDetail>(done => { resolve = done; });
  const connection = { adapter: { detail: () => detail } } as unknown as Connection;
  const saved: unknown[] = [];
  const memory = new PlaybackTrackMemory(() => ({} as VelaState), {
    rememberAudio: (...args) => { saved.push(args); },
    rememberSubtitle: (...args) => { saved.push(args); },
  });
  const context = { sessionId: 'first', serverId: 'server', viewerId: 'first-viewer', titleId: 'episode', connection };
  memory.set(context);
  memory.remember({ sessionId: 'first' } as PlaybackPlan, 'subtitle', null);
  memory.set({ ...context, sessionId: 'second', viewerId: 'second-viewer' });
  resolve({ title: { kind: 'episode', showId: 'series' } } as TitleDetail);
  await detail;
  expect(saved).toEqual([['server', 'first-viewer', 'series', null]]);
});
