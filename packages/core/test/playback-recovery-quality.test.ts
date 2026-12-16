import { expect, test } from 'bun:test';
import { VelaError } from '../src/adapter/errors';
import type { VelaState } from '../src/store';
import { Playback, initialPlayback } from '../src/store/playback';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';
import type { PlaybackPath, PlaybackPlan, SessionCommand } from '../src/wire';

const quality = { width: 960, height: 540, bitrate: 1_100_000 };
const path = (id: string, format: Partial<PlaybackPath> = {}): PlaybackPath => ({
  id, kind: 'transcode', transport: 'hls', url: `https://example.test/${id}.m3u8`,
  readiness: 'ready', qualities: [], boundaries: [], ...format,
}) as PlaybackPath;
const original = path('original', { transport: 'file', kind: 'direct', original: true });
const automatic = path('adaptive', { adaptive: true });
const fixed = path('fixed', { quality });
const renamed = path('renamed', { quality: { ...quality, bitrate: 1_000_000 } });

test.each([
  { name: 'prefers the same path id', paths: [renamed, fixed], expected: fixed.id },
  { name: 'restores a viewer pick accepted after a stale generation retry', paths: [fixed], stale: true, expected: fixed.id },
  { name: 'matches the quality when the path id changed', paths: [renamed], expected: renamed.id },
  { name: 'silently falls back to Automatic when the quality is absent', paths: [], expected: automatic.id },
  { name: 'silently falls back to Automatic when the switch fails', paths: [fixed], refused: true, expected: automatic.id },
  { name: 'leaves engine-selected paths behind', paths: [fixed], engine: true, expected: original.id },
  { name: 'honors a later choice of Automatic', paths: [fixed], automatic: true, expected: automatic.id },
])('session replacement $name', async ({ paths, expected, refused, engine, stale, automatic: chooseAutomatic }) => {
  const previousSet = globalThis.setTimeout, previousClear = globalThis.clearTimeout;
  const timers = new Map<number, { delay: number; fire: () => unknown }>();
  let sequence = 0;
  globalThis.setTimeout = ((fire: () => unknown, delay: number) => {
    const id = ++sequence;
    timers.set(id, { delay, fire });
    return id;
  }) as never;
  globalThis.clearTimeout = ((id: number) => timers.delete(id)) as never;
  const plans = new Map<string, PlaybackPlan>();
  const switches: string[] = [];
  const adapter = {
    startPlayback: async () => {
      const sessionId = `s${plans.size + 1}`;
      const plan: PlaybackPlan = {
        sessionId, revision: 1, sourceGeneration: 1, seekGeneration: 1, positionSeconds: 30, state: 'ready',
        selectedPathId: original.id, paths: [original, automatic, ...(sessionId === 's1' ? [fixed] : paths)],
        audioTracks: [], subtitleTracks: [], selectedSubtitleTrackId: null, chapters: [], fallback: { state: 'unsupported' },
      };
      plans.set(sessionId, plan);
      return plan;
    },
    sessionSnapshot: async (id: string) => ({ plan: plans.get(id)! }),
    command: async (id: string) => plans.get(id)!,
    switchPath: async (id: string, command: SessionCommand) => {
      const plan = plans.get(id)!;
      if (command.kind !== 'switch' || !('pathId' in command)) return plan;
      switches.push(`${id}:${command.pathId}`);
      if (command.sourceGeneration !== plan.sourceGeneration) {
        throw new VelaError({ class: 'conflict', code: 'stale_generation', message: 'Stale generation',
          currentGenerations: { sourceGeneration: plan.sourceGeneration, seekGeneration: plan.seekGeneration },
          retry: { allowed: false } }, 409);
      }
      if (refused && id === 's2' && command.pathId === fixed.id) throw new Error('Path refused');
      const next = { ...plan, selectedPathId: command.pathId, sourceGeneration: plan.sourceGeneration + 1, revision: plan.revision + 1 };
      plans.set(id, next);
      return next;
    },
  };
  const box = new StateBox({ playback: initialPlayback, playerSettings: { metered: false }, auth: { phase: 'signed-in' } } as VelaState);
  const session = { epoch: 0, onReset() {}, ready: async () => ({ adapter, record: { origin: 'https://ether.test' }, plan: (p: PlaybackPlan) => p }),
    negotiate: async () => {}, key: () => 'pick', client: {} };
  const playback = new Playback(box, session as unknown as Session, () => {}, () => {});
  try {
    await playback.start({ kind: 'title', id: 'movie' });
    const pick = async (pathId: string) => {
      const { sourceGeneration, seekGeneration } = box.get().playback.plan!;
      expect(await playback.command('s1', {
        kind: 'switch', pathId, sourceGeneration: stale ? sourceGeneration - 1 : sourceGeneration, seekGeneration, atSeconds: 30, idempotencyKey: pathId,
      }, engine ? 'engine' : 'viewer')).toBe(true);
    };
    await pick(fixed.id);
    if (chooseAutomatic) await pick(automatic.id);
    playback.recover('s1');
    const restart = [...timers.values()].find(timer => timer.delay === 1000);
    expect(restart).toBeDefined();
    await restart!.fire();
    expect(box.get().playback.plan).toMatchObject({ sessionId: 's2', selectedPathId: expected });
    expect(box.get().playback.error).toBe('');
    expect(switches.filter(value => value.startsWith('s2:'))).toEqual(
      expected === original.id ? [] : [...(refused ? ['s2:fixed'] : []), `s2:${expected}`],
    );
  } finally {
    await playback.stop();
    globalThis.setTimeout = previousSet;
    globalThis.clearTimeout = previousClear;
  }
});
