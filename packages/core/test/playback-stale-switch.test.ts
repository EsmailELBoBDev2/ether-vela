import { expect, test } from 'bun:test';
import { VelaError } from '../src/adapter/errors';
import { Playback, initialPlayback } from '../src/store/playback';
import { commandFailure, commandOrigin } from '../src/store/command-failure';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import type { PlaybackPath, PlaybackPlan, SessionCommand } from '../src/wire';

const plan = (generation: number) => ({
  sessionId: 's1', revision: generation, state: 'playing', positionSeconds: 84, sourceGeneration: generation, seekGeneration: generation,
  audioTracks: [], subtitleTracks: [], selectedPathId: 'primary',
  paths: [{ id: 'primary' }, { id: 'quality-1080p20000k-h264-sdr' }],
} as unknown as PlaybackPlan);

// Ether's answer when a version switch moved the session on under a command planned at generation 1.
const stale = () => new VelaError({ class: 'conflict', code: 'stale_generation', message: 'stale generation',
  currentGenerations: { sourceGeneration: 2, seekGeneration: 2 }, retry: { allowed: false } } as never, 409);

function harness(switchPath: (command: SessionCommand) => Promise<PlaybackPlan>) {
  const sent: SessionCommand[] = [];
  const adapter = {
    switchPath: (_id: string, command: SessionCommand) => { sent.push(command); return switchPath(command); },
    command: async (_id: string, command: SessionCommand) => { sent.push(command); return plan(2); },
  };
  const session = { onReset() {}, ready: async () => ({ adapter, plan: (p: PlaybackPlan) => p }), key: () => `key-${sent.length}` };
  const box = new StateBox({ playback: { ...initialPlayback, phase: 'playing', sessionId: 's1', plan: plan(1) } } as VelaState);
  return { sent, box, playback: new Playback(box, session as unknown as Session, () => {}, () => {}) };
}

const switchAt1 = (): Extract<SessionCommand, { kind: 'switch'; pathId: string }> => ({ kind: 'switch', pathId: 'quality-1080p20000k-h264-sdr', atSeconds: 85.9,
  sourceGeneration: 1, seekGeneration: 1, idempotencyKey: 'engine-key' });

test('an automatic switch that loses to a version switch is dropped silently, never re-sent', async () => {
  const h = harness(async () => { throw stale(); });
  const before = h.box.get().playback.plan;
  await h.playback.command('s1', switchAt1(), 'engine');
  expect(h.sent).toHaveLength(1);
  const state = h.box.get().playback;
  expect(state.error).toBe('');
  expect(state.plan).toBe(before);
  expect(state.phase).toBe('playing');
});

test("the viewer's quality pick that goes stale is re-sent once at the server's generations", async () => {
  const h = harness(async command => {
    if (command.sourceGeneration === 1) throw stale();
    return { ...plan(3), selectedPathId: 'quality-1080p20000k-h264-sdr' } as PlaybackPlan;
  });
  await h.playback.command('s1', switchAt1(), 'viewer');
  expect(h.sent).toHaveLength(2);
  expect(h.sent[1]).toMatchObject({ kind: 'switch', pathId: 'quality-1080p20000k-h264-sdr', sourceGeneration: 2, seekGeneration: 2 });
  expect(h.sent[1]!.idempotencyKey).not.toBe('engine-key');
  const state = h.box.get().playback;
  expect(state.plan?.selectedPathId).toBe('quality-1080p20000k-h264-sdr');
  expect(state.error).toBe('');
});

test('a viewer pick is re-sent only once, and only while the session still offers its path', async () => {
  const always = harness(async () => { throw stale(); });
  await always.playback.command('s1', switchAt1(), 'viewer');
  expect(always.sent).toHaveLength(2);
  expect(always.box.get().playback.error).toBe('');

  const gone = harness(async () => { throw stale(); });
  await gone.playback.command('s1', { ...switchAt1(), pathId: 'quality-from-the-old-version' }, 'viewer');
  expect(gone.sent).toHaveLength(1);
  expect(gone.box.get().playback.error).toBe('');
});

test('a refused command shows viewer copy, never the server words; the engine\'s own stays silent', async () => {
  const refuse = () => new VelaError({ class: 'source', code: 'not_available', message: 'not available', retry: { allowed: false } } as never, 409);
  const viewer = harness(async () => { throw refuse(); });
  await viewer.playback.command('s1', switchAt1(), 'viewer');
  expect(viewer.box.get().playback.error).toBe('Could not change the quality. Playback continues.');
  const engine = harness(async () => { throw refuse(); });
  await engine.playback.command('s1', switchAt1(), 'engine');
  expect(engine.box.get().playback.error).toBe('');
});

test('failure copy: stale commands, stops and fallbacks are silent; nothing echoes the error', () => {
  const raw = new Error('stale generation');
  for (const kind of ['seek', 'pause', 'resume', 'tracks', 'switch'] as const) {
    const words = commandFailure({ kind }, raw, 'viewer');
    expect(words).not.toContain('stale');
    expect(words.length).toBeGreaterThan(0);
    expect(commandFailure({ kind }, stale(), 'viewer')).toBe('');
  }
  expect(commandFailure({ kind: 'stop' }, raw, 'viewer')).toBe('');
  expect(commandFailure({ kind: 'prepare-fallback' }, raw, 'engine')).toBe('');
  expect(commandFailure({ kind: 'switch' }, raw, 'engine')).toBe('');
});

test("a switch is the viewer's only while their pick of that path is pending", () => {
  const command = switchAt1();
  expect(commandOrigin(command, 'path:quality-1080p20000k-h264-sdr')).toBe('viewer');
  expect(commandOrigin(command, undefined)).toBe('engine');
  expect(commandOrigin(command, 'auto')).toBe('engine');
  expect(commandOrigin(command, 'path:quality-720p4000k-h264-sdr')).toBe('engine');
  expect(commandOrigin({ kind: 'seek', positionSeconds: 3, sourceGeneration: 1, seekGeneration: 1, idempotencyKey: 'k' }, undefined)).toBe('viewer');
});


const refusal = (status: number) => new VelaError({
  class: 'capacity', code: 'capacity_exhausted', message: 'cannot convert this size', retry: { allowed: false },
}, status);

test.each([409, 503])('HTTP %i recovery refusal returns smaller transcodes by height, then bitrate', async status => {
  const h = harness(async () => { throw refusal(status); });
  const command = switchAt1();
  const path = (id: string, height: number, bitrate: number, kind: PlaybackPath['kind'] = 'transcode'): PlaybackPath => ({
    id, kind, transport: 'hls', mimeType: 'application/vnd.apple.mpegurl', readiness: 'on-demand', boundaries: [],
    qualities: [], quality: { width: height * 16 / 9, height, bitrate },
  });
  h.box.update("playback", playback => ({ ...playback, plan: {
    ...plan(1), paths: [path('primary', 2160, 32, 'direct'), path(command.pathId, 2160, 30),
      path('larger', 2160, 39), path('small', 720, 5), path('equal', 2160, 30), path('remux', 1080, 10, 'remux'),
      path('same-height', 2160, 20), path('mid-small', 1080, 9), path('mid', 1080, 12)],
  } }));
  const smaller: string[][] = [];
  await h.playback.command('s1', command, 'engine', undefined, undefined, undefined, ids => smaller.push(ids));
  expect(smaller).toEqual([['same-height', 'mid', 'mid-small', 'small']]);
  expect(h.box.get().playback.error).toBe('');
});

test('a lost response, stale generation, and viewer refusal do not signal recovery', async () => {
  for (const [error, origin] of [[new TypeError('connection lost'), 'engine'], [stale(), 'engine'], [refusal(409), 'viewer']] as const) {
    const h = harness(async () => { throw error; });
    const answers: string[][] = [];
    await h.playback.command('s1', switchAt1(), origin, undefined, undefined, undefined, ids => answers.push(ids));
    expect(answers).toEqual([]);
    expect(h.box.get().playback.error).toBe(origin === 'viewer' ? 'Could not change the quality. Playback continues.' : '');
  }
});

test('an unoffered prepare-fallback reports a refusal immediately', async () => {
  const h = harness(async () => plan(1));
  const answers: string[][] = [];
  await h.playback.command('s1', { kind: 'prepare-fallback', maxBitrate: 20_000_000,
    idempotencyKey: 'prepare', sourceGeneration: 1, seekGeneration: 1 }, 'engine',
    undefined, undefined, undefined, ids => answers.push(ids));
  expect(answers).toEqual([[]]);
});

test.each(['new command', 'new generation', 'new session'])('a late recovery refusal after a %s is ignored', async change => {
  const reply = Promise.withResolvers<PlaybackPlan>();
  const h = harness(command => command.idempotencyKey === 'engine-key' ? reply.promise : Promise.reject(refusal(503)));
  const answers: string[] = [];
  const older = h.playback.command('s1', switchAt1(), 'engine',
    undefined, undefined, undefined, () => answers.push('old'));
  await Promise.resolve();
  expect(h.sent).toHaveLength(1);
  if (change === 'new command') {
    await h.playback.command('s1', { ...switchAt1(), idempotencyKey: 'new-key' }, 'engine',
      undefined, undefined, undefined, () => answers.push('new'));
  } else {
    const next = change === 'new generation' ? plan(2) : { ...plan(1), sessionId: 's2' };
    h.box.update("playback", playback => ({ ...playback, sessionId: next.sessionId, plan: next }));
  }
  reply.reject(refusal(409));
  await older;
  expect(answers).toEqual(change === 'new command' ? ['new'] : []);
});

test('an older accepted recovery cannot replace the newer recovery plan', async () => {
  const old = Promise.withResolvers<PlaybackPlan>();
  const h = harness(command => command.idempotencyKey === 'engine-key' ? old.promise : Promise.resolve(plan(2)));
  const ignored = () => { throw new Error('Expected a successful reply'); };
  const earlier = h.playback.command('s1', switchAt1(), 'engine', undefined, undefined, undefined, ignored);
  await Promise.resolve();
  await h.playback.command('s1', { ...switchAt1(), idempotencyKey: 'new-key' }, 'engine',
    undefined, undefined, undefined, ignored);
  old.resolve(plan(3));
  expect(await earlier).toBe(false);
  expect(h.box.get().playback.plan?.sourceGeneration).toBe(2);
});
