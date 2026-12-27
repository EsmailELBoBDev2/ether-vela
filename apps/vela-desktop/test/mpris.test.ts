import { expect, test } from 'bun:test';
import { EventEmitter } from 'node:events';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { episodeAfter, episodeBefore } from '../../../packages/core/src/adapter/series';
import type { Title, TitleDetail } from '../../../packages/core/src/wire';

const { readState, createMediaState } = require('../linux/mpris-state');
const { startMpris } = require('../linux/mpris');

const video = { id: 1, title: 'An episode', status: 'playing', moving: true, position: 10.5,
  duration: 600, rate: 1.25, next: true, previous: true, seek: { start: 0, end: 600 }, seekSerial: 0 };

test('maps video metadata and the clock to typed MPRIS properties', () => {
  let now = 10;
  const state = createMediaState(() => now);
  state.update('video', readState({ ...video, artwork: 'https://media.invalid/poster?grant=private' }));
  expect(state.properties()).toMatchObject({
    PlaybackStatus: 'Playing', CanPlay: true, CanPause: true, CanSeek: true, Rate: 1.25,
    Metadata: { 'xesam:title': ['s', 'An episode'], 'mpris:length': ['x', 600_000_000n] },
  });
  expect(state.properties().Metadata['mpris:trackid'][1]).toMatch(/^\/org\/mpris\/MediaPlayer2\/track\/\d+$/);
  expect(state.properties().Metadata['mpris:artUrl']).toBeUndefined();
  now += 2_000;
  expect(state.position()).toBe(13_000_000n);
  expect(state.update('video', readState({ ...video, position: 13, status: 'paused' }))).toBe(false);
  now += 2_000;
  expect(state.position()).toBe(13_000_000n);
  expect(state.update('video', readState({ ...video, status: 'paused', position: 15, seekSerial: 1 }))).toBe(true);
});

test('routes transport commands to the current video and guards against stale or unavailable commands', () => {
  const state = createMediaState(() => 0);
  state.update('video', readState(video));
  const send = (action: string, value?: number) => ({ kind: 'video', id: 1, action, value });
  expect(state.command('Play')).toBeNull();
  expect(state.command('Pause')).toEqual(send('pause'));
  expect(state.command('PlayPause')).toEqual(send('pause'));
  expect(state.command('Stop')).toEqual(send('stop'));
  expect(state.command('Next')).toEqual(send('next'));
  expect(state.command('Previous')).toEqual(send('previous'));
  expect(state.command('Seek', 500_000n)).toEqual(send('seek', 11));
  expect(state.command('Seek', -50_000_000n)).toEqual(send('seek', 0));
  expect(state.command('Seek', 700_000_000n)).toEqual(send('next'));
  const track = state.properties().Metadata['mpris:trackid'][1];
  expect(state.command('SetPosition', track, 29_500_000n)).toEqual(send('seek', 29.5));
  expect(state.command('SetPosition', track, -1n)).toBeNull();
  expect(state.command('SetPosition', track, 601_000_000n)).toBeNull();
  state.update('video', readState({ ...video, id: 2, status: 'paused', next: false, previous: false }));
  expect(state.command('SetPosition', track, 29_500_000n)).toBeNull();
  expect(state.command('Next')).toBeNull();
  expect(state.command('Previous')).toBeNull();
  expect(state.command('PlayPause')).toMatchObject({ kind: 'video', id: 2, action: 'play' });
  expect(state.command('Play')).toMatchObject({ kind: 'video', id: 2, action: 'play' });
});

test('live length stays absent and seeking is confined to a reported rewind window', () => {
  const state = createMediaState(() => 0);
  state.update('video', readState({ ...video, live: true, position: 190, seek: undefined }));
  expect(state.properties().Metadata['mpris:length']).toBeUndefined();
  expect(state.properties().CanSeek).toBe(false);
  expect(state.command('Seek', -20_000_000n)).toBeNull();
  state.update('video', readState({ ...video, live: true, position: 190, seek: { start: 100, end: 195 } }));
  expect(state.properties().Metadata['mpris:length']).toBeUndefined();
  expect(state.properties().CanSeek).toBe(true);
  expect(state.command('Seek', -100_000_000n)).toMatchObject({ action: 'seek', value: 100 });
  expect(state.command('Seek', 20_000_000n)).toMatchObject({ action: 'seek', value: 195 });
});

function mockBus(reply = 1) {
  const log: string[] = [];
  const commands: unknown[] = [];
  const changes: Record<string, unknown>[] = [];
  const objects = new Map<string, any>();
  const claims: unknown[] = [];
  let disconnects = 0;
  // The library's own shape: members land on the prototype, and every instance hides them behind undefined fields.
  class Interface {
    $properties?: Record<string, unknown> = undefined;
    $methods?: Record<string, unknown> = undefined;
    $signals?: Record<string, unknown> = undefined;
    constructor(readonly name: string) {}
    static configureMembers({ properties, methods = {}, signals = {} }: Record<string, Record<string, unknown>>) {
      Object.assign(this.prototype, { $properties: properties, $methods: methods, $signals: signals });
    }
    static emitPropertiesChanged(target: Interface, properties: Record<string, unknown>) {
      for (const name of Object.keys(properties)) if (!target.$properties?.[name]) throw new Error('unknown property: ' + name);
      changes.push(properties);
    }
  }
  class Variant {
    constructor(readonly signature: string, readonly value: unknown) {}
  }
  const bus = Object.assign(new EventEmitter(), {
    export(path: string, iface: Interface) { objects.set(path + '#' + iface.name, iface); },
    requestName(name: string, flags: number) { claims.push([name, flags]); return Promise.resolve(reply); },
    disconnect() { disconnects++; },
  });
  const options = {
    log: (line: string) => log.push(line), send: (command: unknown) => commands.push(command), raise() {},
    env: { DBUS_SESSION_BUS_ADDRESS: 'unix:path=/ignored' },
    load: () => ({ interface: { Interface }, Variant, RequestNameReply: { PRIMARY_OWNER: 1 },
      NameFlag: { DO_NOT_QUEUE: 4 }, sessionBus: () => bus }),
  };
  return { options, log, changes, commands, claims, bus, disconnects: () => disconnects,
    player: () => objects.get('/org/mpris/MediaPlayer2#org.mpris.MediaPlayer2.Player') };
}

test('uses a single service for music and video and publishes only locally owned artwork', async () => {
  const fixture = mockBus();
  const host = startMpris(fixture.options);
  try {
    await Promise.resolve();
    const player = fixture.player();
    expect(Object.keys(player.$methods)).toContain('PlayPause');
    expect(fixture.claims).toEqual([['org.mpris.MediaPlayer2.vela', 4]]);
    host.receive('audio', { ...video, id: 3, title: 'Music', artist: 'Artist', status: 'paused' });
    expect(player.Metadata['xesam:artist'].value).toEqual(['Artist']);
    const audioTrack = player.Metadata['mpris:trackid'].value;
    host.receive('video', { ...video, id: 4, artUrl: 'https://media.invalid?grant=private' });
    expect(player.Metadata['xesam:title'].value).toBe('An episode');
    expect(player.Metadata['mpris:artUrl']).toBeUndefined();
    host.receive('video', 4, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jM3sAAAAASUVORK5CYII=', 'base64'));
    const artUrl = player.Metadata['mpris:artUrl'].value;
    expect(artUrl).toMatch(/^file:\/\//);
    expect(existsSync(fileURLToPath(artUrl))).toBe(true);
    player.PlayPause();
    expect(fixture.commands).toEqual([{ kind: 'video', id: 4, action: 'pause', value: undefined }]);
    host.receive('video', { clear: true, id: 1 });
    expect(player.Metadata['xesam:title'].value).toBe('An episode');
    host.receive('video', { clear: true, id: 4 });
    expect(existsSync(fileURLToPath(artUrl))).toBe(false);
    expect(player.Metadata['xesam:title'].value).toBe('Music');
    expect(player.Metadata['mpris:trackid'].value).not.toBe(audioTrack);
    expect(player.PlaybackStatus).toBe('Paused');
    player.Play();
    expect(fixture.commands.at(-1)).toMatchObject({ kind: 'audio', id: 3, action: 'play' });
    expect(fixture.changes.some(change => 'Position' in change)).toBe(false);
  } finally {
    host.close();
  }
});

test('missing and occupied session buses log once and leave transport detached', async () => {
  const absent = mockBus();
  const noBus = startMpris({ ...absent.options, env: {}, load: () => { throw new Error('unexpected load'); } });
  noBus.receive('video', video);
  noBus.close();
  expect(absent.log).toEqual(['MPRIS unavailable: no session bus']);
  expect(absent.claims).toEqual([]);

  const broken = mockBus();
  const disconnected = startMpris(broken.options);
  broken.bus.emit('error', new Error('ECONNREFUSED'));
  broken.bus.emit('error', new Error('late error'));
  disconnected.close();
  expect(broken.log).toEqual(['MPRIS unavailable: session bus connection failed (ECONNREFUSED)']);
  expect(broken.disconnects()).toBe(1);

  const occupied = mockBus(3);
  const collision = startMpris(occupied.options);
  await Promise.resolve();
  collision.receive('video', video);
  collision.close();
  expect(occupied.log).toEqual(['MPRIS unavailable: Vela player name is already taken']);
  expect(occupied.disconnects()).toBe(1);
});

test('previous episode uses catalogue order within a season and across season boundaries', async () => {
  const episode = (seasonNumber: number, episodeNumber: number) =>
    ({ kind: 'episode', id: `s${seasonNumber}e${episodeNumber}`, showId: 'show', seasonId: `s${seasonNumber}`,
      seasonNumber, episodeNumber } as Title);
  const first = episode(1, 1);
  const second = episode(1, 2);
  const nextSeason = episode(3, 1);
  const details: Record<string, Partial<TitleDetail>> = {
    show: { seasons: [3, 1, 2].map(seasonNumber => ({ kind: 'season', id: `s${seasonNumber}`, seasonNumber }) as Title) },
    s1: { episodes: [second, first] }, s2: { episodes: [] }, s3: { episodes: [nextSeason] },
  };
  const read = async (id: string) => details[id] as TitleDetail;
  expect(await episodeBefore(first, read)).toBeNull();
  expect(await episodeBefore(second, read)).toBe(first);
  expect(await episodeBefore(nextSeason, read)).toBe(second);
  expect(await episodeAfter(second, read)).toBe(nextSeason);
});
