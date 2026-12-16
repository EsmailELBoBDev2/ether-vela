import { Playback, initialPlayback } from '../src/store/playback';
import { commandOrigin } from '../src/store/command-failure';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import type { ClientCapabilities, PlaybackPlan } from '../src/wire';

export type Path = {
  id: string; transport: 'file' | 'hls'; adaptive?: boolean; original?: boolean; quality?: { dynamicRange?: string };
  initialRenditionId?: string; qualities?: { id: string; dynamicRange?: string }[];
};

export const hdrClient = {
  device: { id: 'apple-tv', name: 'Apple TV', platform: 'tvos' }, protocolVersions: [0], containers: ['mp4'],
  videoCodecs: ['h264', 'hevc'], audioCodecs: ['aac'], subtitleFormats: [], hdr: ['hdr10', 'hdr10+', 'hlg', 'dv'],
  dolbyVisionProfiles: ['5', '7', '8.1', '8.4'],
} as unknown as ClientCapabilities;

/** A playback with a fake clock: `advance` fires every timer that falls due, in order. */
export async function harness(path: Path, output: () => 'sdr' | 'sdrRefused' | 'hdrProven' | 'hdrUnproven' | null | undefined, probe?: () => Promise<boolean>, client = hdrClient) {
  const timers = new Map<number, { at: number; fire: () => unknown }>();
  let sequence = 0, clock = 1_000_000;
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout, originalNow = Date.now;
  const trace: string[] = [];
  const ids = new Map<string, number>();
  const record = (...values: unknown[]) => trace.push(JSON.stringify([clock, ...values], (key, value) => {
    if (key === 'observedAt') return clock;
    if (key !== 'idempotencyKey') return value;
    if (!ids.has(value)) ids.set(value, ids.size);
    return ids.get(value);
  }));
  globalThis.setTimeout = ((fire: () => unknown, ms: number) => {
    const id = ++sequence;
    timers.set(id, { at: clock + (ms ?? 0), fire });
    record('timer', id, ms);
    return id;
  }) as never;
  globalThis.clearTimeout = ((id: number) => { if (timers.delete(id)) record('clear', id); }) as never;
  Date.now = () => clock;
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const advance = async (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      clock = Math.max(clock, due[1].at);
      record('fire', due[0]);
      timers.delete(due[0]);
      await due[1].fire();
      await settle();
    }
    clock = end;
  };
  const requests: any[] = [];
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  const plan = (id: string, positionSeconds = 0) => ({
    sessionId: id, revision: 1, state: 'playing', positionSeconds, audioTracks: [], subtitleTracks: [], sourceGeneration: 0,
    seekGeneration: 0, selectedPathId: path.id, paths: [
      { readiness: 'ready', url: '/m.m3u8', kind: 'transcode', ...path },
      { readiness: 'ready', url: '/auto.m3u8', kind: 'transcode', id: 'auto', transport: 'hls', quality: { dynamicRange: 'hdr10' } },
      { readiness: 'ready', url: '/a.m3u8', kind: 'transcode', id: 'adaptive', transport: 'hls', adaptive: true, quality: { dynamicRange: 'hdr10' } },
      { readiness: 'ready', url: '/f.m3u8', kind: 'transcode', id: 'f4k', transport: 'hls', quality: { dynamicRange: 'hdr10' } },
    ],
  } as unknown as PlaybackPlan);
  let switchedVersion: PlaybackPlan | undefined;
  const stops: { sessionId: string; generation: number }[] = [];
  const adapter = new Proxy({
    startPlayback: async (request: any) => {
      requests.push(request);
      return plan(`s${requests.length}`, request.positionSeconds);
    },
    reportObservation: async () => ({ accepted: true }),
    prepareFallback: async (id: string) => plan(id),
    sessionSnapshot: async (id: string) => ({ plan: plan(id) }),
    changeTracks: async (id: string) => plan(id),
    switchPath: async (id: string, command: { pathId: string; idempotencyKey: string }) => {
      if (command.idempotencyKey === 'pending') await waiting;
      if (command.idempotencyKey === 'reject') throw new Error('Path refused');
      return { ...plan(id), selectedPathId: command.pathId };
    },
    titleVersions() {}, clearVersionChoice() {},
    switchVersion: async (id: string) => {
      if (switchedVersion) return switchedVersion;
      await waiting;
      return { ...plan(id), selectedVersionId: 'release' };
    },
    command: async (id: string, command: { kind: string; sourceGeneration: number }) => {
      if (command.kind === 'stop') stops.push({ sessionId: id, generation: command.sourceGeneration });
      return plan(id);
    },
  }, {
    get(target, key) {
      const value = Reflect.get(target, key);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        record(key, ...args);
        return value(...args);
      };
    },
  });
  let asked = 0;
  const session = {
    epoch: 0, onReset() {}, ready: async () => ({ adapter, record: { origin: 'https://ether.test' }, plan: (p: PlaybackPlan) => p }), negotiate: async () => {},
    key: () => 'key', client,
    playbackHDROutput: async () => output(),
    hdrOutput: async () => {
      asked++;
      return probe ? (await probe() ? 'hdrUnproven' : 'hdrProven') : output();
    },
    get reportsHDROutput() { return output() !== undefined; },
  };
  const box = new StateBox({ playback: initialPlayback, playerSettings: { metered: false }, auth: { phase: 'signed-in' } } as VelaState);
  box.subscribe(() => {
    const { phase, sessionId, plan, error, retryAfterSeconds } = box.get().playback;
    record('state', phase, sessionId, plan?.selectedPathId, error, retryAfterSeconds);
  });
  const playback = new Playback(box, session as unknown as Session, () => {}, () => {});
  const restore = () => { globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; Date.now = originalNow; };
  const current = () => box.get().playback.sessionId;
  const loading = (extra: Record<string, unknown> = {}) =>
    playback.snapshot({ sessionId: current(), live: null, position: 0, state: 'loading', ...extra } as never);
  return { playback, box, session, requests, trace, record, release, advance, settle, restore, current, loading, plan, stops,
    admitVersion: (value: PlaybackPlan) => { switchedVersion = value; }, asked: () => asked };
}

export const remoteHDR: Path = { id: 'hls', transport: 'hls', quality: { dynamicRange: 'hdr10' } };

export function refusal(plan: PlaybackPlan) {
  return { sessionId: plan.sessionId, revision: plan.revision, sourceGeneration: plan.sourceGeneration,
    seekGeneration: plan.seekGeneration, pathId: plan.selectedPathId, hasSource: true,
    code: -11868, eligible: true, switching: false };
}

// Same controller inputs on a platform with no output hook and on one with no usable refusal.
// Native path selection is exercised separately in the Swift fixture.
const ordinary = ['absent', 'switching', 'ineligible', 'presented', 'pending quality', 'pending version',
  'version', 'source', 'SDR rung', 'unknown', 'SDR request', 'exhausted'];
const mismatches = ['session', 'source generation', 'seek generation', 'revision', 'path', 'preparing', 'other code'];
export const scripts = ['adaptive switch', 'adaptive prepare', 'decoder', 'quiet', 'quiet adaptive', 'forward switch', 'forward prepare']
  .flatMap(event => [
    ...ordinary,
    ...(event.startsWith('quiet') ? ['fixed', 'missing sample'] : mismatches),
    ...(event.startsWith('forward') ? ['eligible', 'fixed', 'repeated'] : []),
  ].map(row => ({ event, row })));
scripts.push({ event: 'adaptive prepare', row: 'viewer switches' });

export async function ordinaryTrace({ event, row }: typeof scripts[number], reports: boolean) {
  const adaptive = event.startsWith('adaptive') || event === 'quiet adaptive';
  const quiet = event.startsWith('quiet');
  const path = { ...remoteHDR, adaptive, readiness: row === 'preparing' ? 'preparing' : 'ready',
    quality: row === 'unknown' ? undefined : remoteHDR.quality,
    qualities: row === 'SDR rung' ? [{ id: 'low', dynamicRange: 'sdr' }] : undefined };
  const output = row === 'switching' || row === 'missing sample' ? null :
    row === 'ineligible' ? 'sdr' : row === 'absent' ? 'hdrProven' : 'hdrUnproven';
  const h = await harness(path, () => reports ? output : undefined, undefined, row === 'SDR request'
    ? { ...hdrClient, hdr: [], dolbyVisionProfiles: [] } : hdrClient);
  const switchPath = (idempotencyKey: string, pathId = 'f4k') => {
    const command = { kind: 'switch' as const, pathId, atSeconds: 42, sourceGeneration: 0, seekGeneration: 0, idempotencyKey };
    return h.playback.command(h.current(), command, commandOrigin(command, `path:${pathId}`));
  };
  try {
    await h.playback.start({ kind: 'title', id: 'film', positionSeconds: 42,
      versionId: row === 'version' ? 'release' : undefined, mediaSourceId: row === 'source' ? 'copy' : undefined });
    if (row === 'exhausted') {
      for (let i = 0; i < 2; i++) {
        h.playback.recover(h.current());
        await h.advance(1000);
      }
    }
    if (row === 'viewer switches') {
      h.record('fixed', await switchPath('fixed', 'auto'), h.playback.hasFixedQuality);
      h.record('adaptive', await switchPath('adaptive', 'adaptive'), h.playback.hasFixedQuality);
      h.record('rejected', await switchPath('reject', 'auto'), h.playback.hasFixedQuality);
    }
    if (row === 'fixed') await switchPath('fixed');
    const pending = row === 'pending quality' ? switchPath('pending')
      : row === 'pending version' ? h.playback.switchVersion(h.current(), 'release') : undefined;
    await h.settle();
    h.loading(row === 'presented' ? { videoPresented: true, state: 'buffering' } : {});
    const plan = h.box.get().playback.plan!;
    const stamp = refusal(plan);
    if (row === 'session') stamp.sessionId = 'old';
    if (row === 'source generation') stamp.sourceGeneration++;
    if (row === 'seek generation') stamp.seekGeneration++;
    if (row === 'revision') stamp.revision++;
    if (row === 'path') stamp.pathId = 'old';
    if (row === 'preparing') stamp.hasSource = false;
    if (row === 'other code') stamp.code = -12642;
    if (row === 'switching') stamp.switching = true;
    if (row === 'ineligible') stamp.eligible = false;
    if (row === 'version' || row === 'source') stamp.hasSource = false;
    const fact = row === 'absent' || row === 'viewer switches' ? undefined : stamp;
    if (event === 'decoder') {
      h.loading({ state: 'failed', failure: { kind: 'decoder' } });
      const taken = fact && h.playback.recoverDecoder?.(fact);
      h.record(taken ? 'restart' : 'show decoder failure');
    } else if (!quiet) {
      const fields = { sourceGeneration: 0, seekGeneration: 0, idempotencyKey: 'engine' };
      const command = event.endsWith('switch')
        ? { ...fields, kind: 'switch' as const, pathId: row === 'fixed' ? 'hls' : 'f4k', atSeconds: 42 }
        : { ...fields, kind: 'prepare-fallback' as const, maxBitrate: 20000000 };
      for (let i = 0; i < (row === 'repeated' ? 3 : 1); i++) {
        h.record('command', command);
        h.record('accepted', await h.playback.command(h.current(), command, 'engine', undefined, fact));
      }
    }
    // End after this recovery. A later stall belongs to a new session with its own eligibility.
    await h.advance(!quiet ? 2000 : row === 'exhausted' ? 45_000 : adaptive ? 32_000 : 12_000);
    h.release();
    await pending;
    await h.playback.stop();
    await h.settle();
    return h.trace;
  } finally { h.release(); h.restore(); }
}
