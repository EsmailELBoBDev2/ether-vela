import { afterEach, expect, test } from 'bun:test';
import { probeSavedSilo, probeServer } from '../src/adapter/probe';
import { SiloAdapter } from '../src/adapter/silo';
import { ServerRegistry } from '../src/session/servers';
import { device, FakeCredentials, MemoryStore, restoreFetch, routeFetch, tokens } from './helpers';
import silo from './fixtures/silo-native.json';

afterEach(restoreFetch);

const publicRoutes = {
  'GET /api/v2/system/identity': silo.identity,
  'GET /api/v2/system/info': silo.info,
  'GET /api/v2/theme/branding': silo.branding,
  'GET /api/v2/auth/providers': { password_login: true },
  'GET /api/v2/auth/device/capability': { state: 'available' },
};
const profile = { ...tokens().viewer, id: 'profile-1', policyRevision: 'silo-profile' };
const base = 'http://media.example';

test('uses native Home and Movies sections in server order and follows visibility changes without a local fallback', async () => {
  let hidden = false;
  const first = silo.home.sections.find(section => section.section_type === 'recently_added')!;
  const calls = routeFetch({
    ...publicRoutes,
    'GET /api/v2/home/sections': () => hidden ? silo.hiddenHome : silo.home,
    'GET /api/v2/library/1/sections': () => hidden ? silo.hiddenMovies : silo.movies,
    [`GET /api/v2/home/sections/${first.id}/items`]: () => hidden ? new Response(null, { status: 404 }) : first,
  });
  const adapter = new SiloAdapter(base, new FakeCredentials({ ...tokens(), viewer: profile }), () => {});
  const home = () => adapter.home(true).then(value => value.rows.map(row => row.name));
  const movies = () => adapter.libraryRows('1').then(rows => rows.map(row => row.name));
  expect(await home()).toEqual(silo.home.sections.map(section => section.title));
  expect(await movies()).toEqual(silo.movies.sections.map(section => section.title));
  expect((await adapter.row('home/' + first.id)).items[0]).toMatchObject({
    kind: 'title', title: { name: 'Vela Fixture', kind: 'movie' },
  });
  hidden = true;
  expect(await home()).toEqual(silo.hiddenHome.sections.map(section => section.title));
  expect(await movies()).toEqual(silo.hiddenMovies.sections.map(section => section.title));
  await expect(adapter.row('home/' + first.id)).rejects.toHaveProperty('status', 404);
  hidden = false;
  expect(await home()).toContain('Recently Added Movies');
  expect(await movies()).toContain('Recently Added Movies');
  const sectionReads = calls.filter(call => call.url.pathname.endsWith('/sections'));
  expect(sectionReads).toHaveLength(6);
  expect(sectionReads.every(call => call.headers.get('X-Profile-Id') === profile.id)).toBe(true);
});

test('prefers a native API at the typed address over its compatibility endpoint', async () => {
  const calls = routeFetch({ ...publicRoutes, 'GET /System/Info/Public': silo.compat });
  expect(await probeServer(base, device, false)).toMatchObject({ kind: 'silo', name: 'Silo', url: base });
  expect(calls.every(call => !call.headers.has('Authorization'))).toBe(true);
});

test('discovers the default native port from a Silo compatibility port and falls back when it is down', async () => {
  let nativeOnline = true;
  const onNativePort = (value: unknown) => ({ url }: { url: URL }) =>
    nativeOnline && url.port === '8090' ? value : new Response(null, { status: 404 });
  routeFetch({
    'GET /System/Info/Public': silo.compat,
    'GET /api/v2/system/identity': onNativePort(silo.identity),
    'GET /api/v2/system/info': onNativePort(silo.info),
    'GET /api/v2/theme/branding': onNativePort(silo.branding),
  });
  const compat = base + ':8096', native = base + ':8090';
  expect(await probeServer(compat, device, false)).toMatchObject({ kind: 'silo', url: native });
  const registry = new ServerRegistry(new MemoryStore());
  const prior = registry.add('jellyfin', 'Silo', compat);
  registry.select(prior.id);
  const detected = await probeSavedSilo(compat, false);
  expect(detected?.url).toBe(native);
  expect(registry.upgradeSilo(prior, detected!.name, detected!.url)).toBe(true);
  expect(registry.read()).toMatchObject({ selectedId: prior.id, servers: [{ id: prior.id, kind: 'silo', origin: native }] });
  nativeOnline = false;
  expect(await probeServer(compat, device, false)).toMatchObject({ kind: 'jellyfin', url: compat });
  expect(await probeSavedSilo(compat, false)).toBeUndefined();
});

test('describes native versions using file IDs and refreshes concurrent reads once', async () => {
  const credentials = new FakeCredentials({ ...tokens(), expiresAt: '2020-01-01T00:00:00Z', viewer: profile });
  const title = silo.home.sections.find(section => section.section_type === 'recently_added')!.items[0]!.content_id;
  const path = '/api/v2/catalog/items/' + title + '/versions';
  const calls = routeFetch({
    [`GET ${path}`]: silo.versions,
    'POST /api/v2/auth/refresh': { access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 600 },
  });
  const adapter = new SiloAdapter(base, credentials, () => {});
  const [a, b] = await Promise.all([adapter.titleVersions(title), adapter.titleVersions(title)]);
  expect(a).toEqual(b);
  expect(a.versions).toEqual([expect.objectContaining({ id: '1', label: '480p · h264 · aac', recommended: true })]);
  expect(calls.filter(call => call.url.pathname.endsWith('/refresh'))).toHaveLength(1);
  expect(calls.filter(call => call.url.pathname === path).every(call => call.headers.get('Authorization') === 'Bearer new-access')).toBe(true);
  expect((await credentials.get())?.refreshToken).toBe('new-refresh');
});

test('maps signed native HLS and direct file plans and keeps progress on the active upstream version', async () => {
  const titleId = silo.home.sections.find(section => section.section_type === 'recently_added')!.items[0]!.content_id;
  const credentials = new FakeCredentials({ ...tokens(), viewer: profile });
  const { direct, hls, versions } = silo.playback;
  const calls = routeFetch({
    [`GET /api/v2/catalog/items/${titleId}/versions`]: versions,
    'GET /api/v2/playback/capabilities': { installation_id: 'installation', protocol_versions: [3] },
    'POST /api/v2/playback/start': ({ body }: { body: { file_id: string } }) => body.file_id === '1' ? hls : direct,
    [`DELETE /api/v2/playback/${hls.session_id}`]: new Response(null, { status: 204 }),
    [`DELETE /api/v2/playback/${direct.session_id}`]: new Response(null, { status: 204 }),
    [`POST /api/v2/playback/${direct.session_id}/progress`]: { accepted: true },
  });
  const adapter = new SiloAdapter(base, credentials, () => {});
  const client = { device, protocolVersions: [0], containers: ['mp4'], videoCodecs: ['h264'],
    audioCodecs: ['aac'], subtitleFormats: ['vtt'], hls: true, mse: true };
  const first = await adapter.startPlayback({ titleId, client, idempotencyKey: 'first-playback' });
  expect(first.paths[0]).toMatchObject({ transport: 'hls', kind: 'remux', url: base + hls.playback_plan.stream.url });
  expect(first.versions?.map(version => version.label)).toEqual([
    'Vela Fixture (2026).mp4 · 480p · h264 · aac', 'Vela Fixture Alternate (2026).mp4 · 480p · h264 · aac',
  ]);
  expect(first.audioTracks.map(track => track.language)).toEqual(['en', 'fr']);
  const command = { kind: 'version' as const, versionId: '2', idempotencyKey: 'second-playback',
    sourceGeneration: first.sourceGeneration, seekGeneration: first.seekGeneration, positionSeconds: 16 };
  const switched = await adapter.switchVersion(first.sessionId, command);
  expect(switched).toMatchObject({ sessionId: first.sessionId, selectedVersionId: '2', sourceGeneration: 1, positionSeconds: 16 });
  expect(switched.paths[0]).toMatchObject({ transport: 'file', kind: 'direct', range: true });
  expect(await adapter.switchVersion(first.sessionId, command)).toEqual(switched);

  const generation = { sourceGeneration: switched.sourceGeneration, seekGeneration: switched.seekGeneration };
  const observation = { ...generation, idempotencyKey: 'one-observation', sequence: 1, observedAt: '2026-11-30T00:00:00Z',
    state: 'playing' as const, positionSeconds: 20, selectedPathId: switched.selectedPathId, playableRanges: [] };
  await adapter.reportObservation(first.sessionId, { ...observation, sourceGeneration: first.sourceGeneration });
  await adapter.reportObservation(first.sessionId, observation);
  await adapter.reportObservation(first.sessionId, observation);
  const progress = calls.filter(call => call.url.pathname.endsWith('/progress'));
  expect(progress).toHaveLength(1);
  expect(progress[0]).toMatchObject({ url: new URL(base + `/api/v2/playback/${direct.session_id}/progress`), body: { position: 20, sequence: 1 } });
  await adapter.command(first.sessionId, { ...generation, kind: 'stop', idempotencyKey: 'stop-playback' });
  expect((await adapter.sessionSnapshot(first.sessionId)).plan.state).toBe('ended');
  const stops = calls.filter(call => call.method === 'DELETE');
  expect(stops.map(call => call.url.pathname)).toEqual([`/api/v2/playback/${hls.session_id}`, `/api/v2/playback/${direct.session_id}`]);
  const stopIds = stops.map(call => (call.body as { stop_id: string }).stop_id);
  expect(stopIds[0]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(stopIds[1]).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  expect(new Set(stopIds).size).toBe(2);
});

test('subtitle IDs use the same inventory indexes as native track selection', async () => {
  const titleId = silo.home.sections.find(section => section.section_type === 'recently_added')!.items[0]!.content_id;
  const { hls, versions } = silo.playback;
  const selected = { id: 'playable', index: 1 };
  const decision = { ...hls, playback_plan: { ...hls.playback_plan,
    subtitle: { inventory: [{ track_id: 'unplayable', unplayable: true }, { track_id: 'playable', codec: 'vtt' }] },
    selected_tracks: { ...hls.playback_plan.selected_tracks, subtitle: selected },
  } };
  const calls = routeFetch({
    [`GET /api/v2/catalog/items/${titleId}/versions`]: versions,
    'GET /api/v2/playback/capabilities': { installation_id: 'installation', protocol_versions: [3] },
    'POST /api/v2/playback/start': decision,
    [`POST /api/v2/playback/${hls.session_id}/replan`]: decision,
  });
  const adapter = new SiloAdapter(base, new FakeCredentials({ ...tokens(), viewer: profile }), () => {});
  const client = { device, protocolVersions: [0], containers: ['mp4'], videoCodecs: ['h264'],
    audioCodecs: ['aac'], subtitleFormats: ['vtt'], hls: true, mse: true };
  const first = await adapter.startPlayback({ titleId, client, idempotencyKey: 'start-subtitles' });
  expect(first.subtitleTracks.map(track => track.id)).toEqual(['subtitle:1']);
  expect(first.selectedSubtitleTrackId).toBe('subtitle:1');
  const command = { kind: 'tracks', sourceGeneration: first.sourceGeneration, seekGeneration: first.seekGeneration } as const;
  await expect(adapter.changeTracks(first.sessionId, { ...command, subtitleTrackId: 'subtitle:0', idempotencyKey: 'invalid' }))
    .rejects.toHaveProperty('status', 400);
  await adapter.changeTracks(first.sessionId, { ...command, subtitleTrackId: 'subtitle:1', idempotencyKey: 'valid' });
  expect(calls.filter(call => call.url.pathname.endsWith('/replan'))).toEqual([
    expect.objectContaining({ body: expect.objectContaining({ selected_tracks: expect.objectContaining({ subtitle: selected }) }) }),
  ]);
});
