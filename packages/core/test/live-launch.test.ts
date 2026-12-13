import { expect, test } from 'bun:test';
import type { Channel } from '@vela/protocol/types';
import { launchDestination, readLaunchSettings, saveLaunchSettings } from '../src/live/launch';

const live = { destination: 'live', resumeLastChannel: true } as const;
const home = { destination: 'home', resumeLastChannel: false } as const;

test('launch settings default to Home with resume off and persist without a viewer key', () => {
  const values = new Map<string, string>();
  const storage = {
    get: (key: string) => values.get(key) ?? null,
    set: (key: string, value: string) => { values.set(key, value); },
  };
  expect(readLaunchSettings(storage)).toEqual(home);
  saveLaunchSettings(storage, live);
  expect(readLaunchSettings(storage)).toEqual(live);
  expect([...values.keys()]).toEqual(['launch-settings']);
  values.set('launch-settings', '{broken');
  expect(readLaunchSettings(storage)).toEqual(home);
  values.set('launch-settings', '{"destination":"other","resumeLastChannel":"true"}');
  expect(readLaunchSettings(storage)).toEqual(home);
});

test('Home, unsupported servers and the guide do not look up the last channel', async () => {
  let reads = 0;
  const unexpected = () => { reads++; throw new Error('Unexpected channel lookup'); };
  const source = { channels: unexpected };
  expect(await launchDestination(home, source, unexpected)).toEqual({ kind: 'home' });
  expect(await launchDestination(live, null, unexpected)).toEqual({ kind: 'home' });
  expect(await launchDestination({ ...live, resumeLastChannel: false }, source, unexpected)).toEqual({ kind: 'guide' });
  expect(reads).toBe(0);
});

test('resume finds the remembered channel on a later lineup page and otherwise opens the guide', async () => {
  const second: Channel = { id: 'second', number: '2', name: 'Second', kind: 'channel', artwork: [], favorite: false };
  const source = {
    channels: async (cursor?: string) => cursor
      ? { items: [second], continuation: 'exhausted' as const }
      : { items: [], nextCursor: 'two', continuation: 'more' as const },
  };
  expect(await launchDestination(live, source, () => 'second')).toEqual({ kind: 'channel', id: 'second' });
  expect(await launchDestination(live, source, () => 'removed')).toEqual({ kind: 'guide' });
  expect(await launchDestination(live, source, () => null)).toEqual({ kind: 'guide' });
  expect(await launchDestination(live, { channels: async () => { throw new Error('offline'); } }, () => 'second')).toEqual({ kind: 'guide' });
});
