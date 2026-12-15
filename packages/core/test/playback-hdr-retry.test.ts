import { expect, test } from 'bun:test';
import { Playback, initialPlayback, intendsHDRDelivery, withoutHDR } from '../src/store/playback';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';
import type { ClientCapabilities, PlaybackPlan } from '../src/wire';

type Path = {
  id: string; transport: 'file' | 'hls'; adaptive?: boolean; original?: boolean; quality?: { dynamicRange?: string };
  initialRenditionId?: string; qualities?: { id: string; dynamicRange?: string }[];
};

const hdrClient = {
  device: { id: 'apple-tv', name: 'Apple TV', platform: 'tvos' }, protocolVersions: [0], containers: ['mp4'],
  videoCodecs: ['h264', 'hevc'], audioCodecs: ['aac'], subtitleFormats: [], hdr: ['hdr10', 'hdr10+', 'hlg', 'dv'],
  dolbyVisionProfiles: ['5', '7', '8.1', '8.4'],
} as unknown as ClientCapabilities;

/** A playback with a fake clock: `advance` fires every timer that falls due, in order. */
async function harness(path: Path, output: () => 'sdr' | 'hdrProven' | 'hdrUnproven' | null | undefined, probe?: () => Promise<boolean>, client = hdrClient) {
  const timers = new Map<number, { at: number; fire: () => unknown }>();
  let sequence = 0, clock = 1_000_000;
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout, originalNow = Date.now;
  globalThis.setTimeout = ((fire: () => unknown, ms: number) => { const id = ++sequence; timers.set(id, { at: clock + (ms ?? 0), fire }); return id; }) as never;
  globalThis.clearTimeout = ((id: number) => { timers.delete(id); }) as never;
  Date.now = () => clock;
  const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
  const advance = async (ms: number) => {
    const end = clock + ms;
    for (;;) {
      const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      clock = Math.max(clock, due[1].at);
      timers.delete(due[0]);
      await due[1].fire();
      await settle();
    }
    clock = end;
  };
  const requests: any[] = [];
  let selected = path;
  const plan = (id: string, positionSeconds = 0) => ({
    sessionId: id, state: 'playing', positionSeconds, audioTracks: [], subtitleTracks: [], sourceGeneration: 0,
    seekGeneration: 0, selectedPathId: selected.id, paths: [{ readiness: 'ready', url: '/m.m3u8', kind: 'transcode', ...selected }],
  } as unknown as PlaybackPlan);
  const adapter = {
    startPlayback: async (request: any) => { requests.push(request); return plan(`s${requests.length}`, request.positionSeconds); },
    sessionSnapshot: async (id: string) => ({ plan: plan(id) }),
    changeTracks: async (id: string) => plan(id),
    command: async (id: string) => plan(id),
  };
  let asked = 0;
  const session = {
    epoch: 0, onReset() {}, ready: async () => ({ adapter, plan: (p: PlaybackPlan) => p }), negotiate: async () => {},
    key: () => 'key', client,
    hdrOutput: async () => {
      asked++;
      return probe ? (await probe() ? 'hdrUnproven' : 'hdrProven') : output();
    },
    get reportsHDROutput() { return output() !== undefined; },
  };
  const box = new StateBox({ playback: initialPlayback, auth: { phase: 'signed-in' } } as VelaState);
  const playback = new Playback(box, session as unknown as Session, () => {}, () => {});
  const restore = () => { globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; Date.now = originalNow; };
  const current = () => box.get().playback.sessionId;
  const loading = (extra: Record<string, unknown> = {}) =>
    playback.snapshot({ sessionId: current(), live: null, position: 0, state: 'loading', ...extra } as never);
  return { playback, box, session, requests, advance, settle, restore, current, loading, plan, asked: () => asked, select: (next: Path) => { selected = next; } };
}

const remoteHDR: Path = { id: 'hls', transport: 'hls', quality: { dynamicRange: 'hdr10' } };

test('only an automatic HDR start on a settled, eligible display can restart once in SDR', async () => {
  const rows: [condition: string, refusal: string, quiet: string][] = [
    ['eligible', 'restart SDR', 'restart SDR'],
    ['switching', 'ordinary', 'ordinary'],
    ['ineligible', 'ordinary', 'ordinary'],
    ['fixed quality', 'ordinary', 'ordinary'],
    ['specific version', 'ordinary', 'ordinary'],
    ['specific source', 'ordinary', 'ordinary'],
    ['presented', 'ignored', 'ordinary'],
    ['SDR declaration', 'ordinary', 'ordinary'],
    ['unknown delivery', 'ordinary', 'ordinary'],
    ['SDR delivery', 'ordinary', 'ordinary'],
    ['proven', 'restart SDR', 'ordinary'],
    ['second attempt', 'still SDR', 'still SDR'],
    ['next title', 'restart SDR', 'restart SDR'],
  ];
  for (const trigger of ['refusal', 'quiet']) for (const [row, refusal, quiet] of rows) {
    const label = `${trigger} / ${row}`;
    const path = row === 'unknown delivery' ? { ...remoteHDR, quality: undefined }
      : row === 'SDR delivery' ? { ...remoteHDR, quality: { dynamicRange: 'sdr' } } : remoteHDR;
    let output: 'hdrUnproven' | 'hdrProven' | 'sdr' | null = row === 'proven' ? 'hdrProven' : 'hdrUnproven';
    const h = await harness(path, () => output, undefined, row === 'SDR declaration' ? withoutHDR(hdrClient) : hdrClient);
    const fire = async (second = false) => {
      if (trigger === 'refusal') await h.playback.hdrRefused(h.current(), 0);
      await h.advance(trigger === 'refusal' ? 2_000 : second ? 22_000 : 12_000);
    };
    try {
      await h.playback.start({ kind: 'title', id: 'film',
        versionId: row === 'specific version' ? 'release' : undefined,
        mediaSourceId: row === 'specific source' ? 'source' : undefined });
      h.loading();
      if (row === 'second attempt' || row === 'next title') {
        await fire();
        expect(h.requests[1].client.hdr, label).toEqual([]);
        if (row === 'next title') {
          await h.playback.start({ kind: 'title', id: 'next' });
          expect(h.requests.at(-1).client.hdr, label).toEqual(hdrClient.hdr);
        }
        h.loading();
      }
      // Change display facts after the request. A new declaration cannot rewrite that request.
      if (row === 'switching') output = null;
      if (row === 'ineligible') output = 'sdr';
      if (row === 'SDR declaration') h.session.client = hdrClient;
      if (row === 'fixed quality') h.playback.rememberActiveQuality(h.current(), path.id);
      if (row === 'presented') h.loading({ state: 'buffering', videoPresented: true, position: 1 });
      const before = h.requests.length, probes = h.asked();
      await fire(row === 'second attempt');
      const request = h.requests[before];
      const outcome = !request ? 'ignored' : request.client.hdr.length ? 'ordinary' :
        row === 'second attempt' && h.asked() === probes ? 'still SDR' : 'restart SDR';
      expect(outcome, label).toBe(trigger === 'refusal' ? refusal : quiet);
      if (row === 'fixed quality') expect(h.playback.hasFixedQuality, label).toBe(true);
      if (row === 'specific version') expect(request.versionId, label).toBe('release');
      if (row === 'specific source') expect(request.mediaSourceId, label).toBe('source');
      await h.playback.stop();
    } finally { h.restore(); }
  }
});

test('a stalled HDR server start on an unproven Apple TV output restarts once in SDR, for that title only', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film', positionSeconds: 600 } as never);
    h.loading();
    expect(h.requests[0].client.hdr).toEqual(hdrClient.hdr);
    await h.advance(12_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual([]);
    expect(h.requests[1].client.dolbyVisionProfiles).toEqual([]);
    expect(h.requests[1].client.dolbyVisionReshape).toEqual(['5']);
    expect(h.requests[1].positionSeconds).toBe(600);
    // The SDR restart stalls as well: the ordinary policy runs on, still SDR, with no second SDR retry.
    h.loading();
    await h.advance(22_000);
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].client.hdr).toEqual([]);
    expect(h.asked()).toBe(1);
    // Bounded: after its last restart the playback gives up rather than retrying forever.
    h.loading();
    await h.advance(45_000);
    expect(h.box.get().playback.phase).toBe('failed');
    expect(h.requests).toHaveLength(3);
    // A stall is not evidence about the display: the next title declares HDR again.
    await h.playback.start({ kind: 'title', id: 'next' } as never);
    expect(h.requests.at(-1).titleId).toBe('next');
    expect(h.requests.at(-1).client.hdr).toEqual(hdrClient.hdr);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('intended HDR delivery: explicit SDR wins, then the target, the opening rendition, or an all-HDR ladder', () => {
  const hls = (extra: Partial<Path>) => ({ id: 'p', transport: 'hls', ...extra }) as never;
  const hdr = { id: 'base', dynamicRange: 'hdr10' }, dv = { id: 'top', dynamicRange: 'DV' }, sdr = { id: 'sdr', dynamicRange: 'sdr' };
  const rows: [string, Partial<Path>, boolean][] = [
    ['target HDR', { quality: { dynamicRange: 'hdr10' } }, true],
    ['target in capitals', { quality: { dynamicRange: 'HLG' } }, true],
    ['target SDR', { quality: { dynamicRange: 'sdr' } }, false],
    ['target HDR but an SDR rung AVPlayer could pick', { quality: { dynamicRange: 'hdr10' }, qualities: [hdr, sdr] }, false],
    ['opening rendition HDR beside an unknown range', { initialRenditionId: 'base', qualities: [hdr, { id: 'x' }] }, true],
    ['opening rendition SDR', { initialRenditionId: 'sdr', qualities: [hdr, sdr] }, false],
    ['opening rendition HDR beside an SDR rung', { initialRenditionId: 'base', qualities: [hdr, sdr] }, false],
    ['no target or opening rendition, every rung HDR', { qualities: [hdr, dv] }, true],
    ['no target or opening rendition, a rung without a range', { qualities: [hdr, { id: 'x' }] }, false],
    ['opening rendition missing from the ladder, every rung HDR', { initialRenditionId: 'gone', qualities: [hdr] }, true],
    ['with no opening rendition, a rung without an id is not taken for it', { qualities: [{ dynamicRange: 'hdr10' } as never, { id: 'x' }] }, false],
    ['nothing stated', {}, false],
    ['empty ladder', { qualities: [] }, false],
  ];
  for (const [name, extra, expected] of rows) expect(intendsHDRDelivery(hls(extra)), name).toBe(expected);
  expect(intendsHDRDelivery({ id: 'o', transport: 'hls', original: true, quality: { dynamicRange: 'hdr10' } } as never), 'an original over HLS').toBe(false);
  expect(intendsHDRDelivery({ id: 'f', transport: 'file', quality: { dynamicRange: 'hdr10' } } as never), 'a file').toBe(false);
  expect(intendsHDRDelivery(undefined)).toBe(false);
});

test('a stalled start whose ladder is all HDR restarts in SDR; a mixed ladder does not', async () => {
  const hdr = { id: 'base', dynamicRange: 'hdr10' };
  for (const [qualities, sdr] of [[[hdr, { id: 'top', dynamicRange: 'dv' }], true], [[hdr, { id: 'sdr', dynamicRange: 'sdr' }], false]] as const) {
    const h = await harness({ id: 'adaptive', transport: 'hls', qualities: [...qualities] }, () => 'hdrUnproven');
    try {
      await h.playback.start({ kind: 'title', id: 'film' } as never);
      h.loading();
      await h.advance(12_000);
      expect(h.requests.length).toBe(2);
      expect(h.requests[1].client.hdr).toEqual(sdr ? [] : hdrClient.hdr);
      await h.playback.stop();
    } finally { h.restore(); }
  }
});

test('a cold adaptive HDR transcode gets its full startup budget before a single SDR restart', async () => {
  const h = await harness({ ...remoteHDR, adaptive: true }, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    await h.advance(29_000);
    expect(h.asked()).toBe(0);
    expect(h.requests).toHaveLength(1);
    await h.advance(3_000);
    expect(h.requests[1].client.hdr).toEqual([]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('matching enabled keeps HDR on a quiet start and on the next title', async () => {
  const h = await harness(remoteHDR, () => 'hdrProven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    await h.advance(12_000);
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    h.playback.snapshot({ sessionId: h.current(), live: null, position: 1, state: 'playing', videoPresented: true } as never);
    await h.playback.start({ kind: 'title', id: 'next' } as never);
    expect(h.requests.at(-1).client.hdr).toEqual(hdrClient.hdr);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a start that presents while the output is probed is left playing', async () => {
  let answer!: (unproven: boolean) => void;
  const h = await harness(remoteHDR, () => 'hdrUnproven', () => new Promise(resolve => { answer = resolve; }));
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    await h.advance(10_500);
    expect(h.asked()).toBe(1);
    h.playback.snapshot({ sessionId: h.current(), live: null, position: 1, state: 'playing', videoPresented: true } as never);
    answer(true);
    await h.settle();
    h.playback.snapshot({ sessionId: h.current(), live: null, position: 3, state: 'playing', videoPresented: true } as never);
    await h.advance(2_000);
    expect(h.requests).toHaveLength(1);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a start that moves to another path while the output is probed is not restarted', async () => {
  let answer!: (unproven: boolean) => void;
  const h = await harness(remoteHDR, () => 'hdrUnproven', () => new Promise(resolve => { answer = resolve; }));
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    await h.advance(10_500);
    expect(h.asked()).toBe(1);
    // The server moves the session to another path; the next plan read carries it.
    h.select({ id: 'fallback', transport: 'hls', quality: { dynamicRange: 'sdr' } });
    await h.advance(5_000);
    expect(h.box.get().playback.plan?.selectedPathId).toBe('fallback');
    answer(true);
    await h.settle();
    expect(h.requests).toHaveLength(1);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a stall keeps HDR where the output is proven, the path delivers SDR or states no range, or the engine plays the original', async () => {
  const cases: [string, Path, 'sdr' | 'hdrProven' | 'hdrUnproven' | undefined][] = [
    ['proven HDR output', remoteHDR, 'hdrProven'],
    ['a platform without the hook', remoteHDR, undefined],
    ['an HDR source delivered in SDR', { id: 'hls', transport: 'hls', quality: { dynamicRange: 'sdr' } }, 'hdrUnproven'],
    ['a path that states no range', { id: 'hls', transport: 'hls' }, 'hdrUnproven'],
    ['the original file', { id: 'file', transport: 'file', original: true }, 'hdrUnproven'],
    ['an original over HLS', { id: 'hls', transport: 'hls', original: true, quality: { dynamicRange: 'hdr10' } }, 'hdrUnproven'],
  ];
  for (const [name, path, output] of cases) {
    const h = await harness(path, () => output);
    try {
      await h.playback.start({ kind: 'title', id: 'film' } as never);
      h.loading();
      await h.advance(12_000);
      expect(h.requests.length, name).toBe(2);
      expect(h.requests[1].client.hdr, name).toEqual(hdrClient.hdr);
      // Other platforms recover as before, without asking.
      if (output === undefined) expect(h.asked(), name).toBe(0);
      await h.playback.stop();
    } finally { h.restore(); }
  }
});

test('a slow start that keeps making progress is not taken for a refusal', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    for (let second = 0; second < 40; second += 5) {
      h.loading({ loadProgress: second * 1000 });
      await h.advance(5_000);
    }
    expect(h.requests).toHaveLength(1);
    expect(h.asked()).toBe(0);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a presented title that stalls later recovers as usual', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.playback.snapshot({ sessionId: h.current(), live: null, position: 1, state: 'playing', videoPresented: true } as never);
    h.playback.snapshot({ sessionId: h.current(), live: null, position: 2, state: 'buffering', videoPresented: true } as never);
    await h.advance(12_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a display refusal restarts once in SDR; after that it recovers as usual; another session is ignored', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film', positionSeconds: 42 } as never);
    h.loading();
    expect(await h.playback.hdrRefused('other')).toBe('ignored');
    expect(await h.playback.hdrRefused('s1')).toBe('restarted');
    // The same report again, while that restart is under way: ordinary recovery, which is already running.
    expect(await h.playback.hdrRefused('s1')).toBe('recovered');
    await h.advance(1_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual([]);
    expect(h.requests[1].positionSeconds).toBe(42);
    // The replacement refused too: no second SDR restart; it recovers as usual, still declaring SDR.
    expect(await h.playback.hdrRefused(h.current())).toBe('recovered');
    await h.advance(2_000);
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].client.hdr).toEqual([]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a stale refusal (old source generation, or after the picture appeared) starts nothing', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    expect(await h.playback.hdrRefused('s1', 7)).toBe('ignored');
    h.playback.snapshot({ sessionId: 's1', live: null, position: 1, state: 'playing', videoPresented: true } as never);
    expect(await h.playback.hdrRefused('s1', 0)).toBe('ignored');
    h.playback.snapshot({ sessionId: 's1', live: null, position: 3, state: 'playing', videoPresented: true } as never);
    await h.advance(3_000);
    expect(h.requests).toHaveLength(1);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a refusal on a proven output also restarts once in SDR (the player checked the display)', async () => {
  const h = await harness(remoteHDR, () => 'hdrProven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    expect(await h.playback.hdrRefused('s1', 0)).toBe('restarted');
    await h.advance(1_000);
    expect(h.requests[1].client.hdr).toEqual([]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('the SDR restart is kept when recovery does not restart, and for the owner handing back the replacement only', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'channel', id: 'hdr-live' } as never);
    h.loading();
    // Already recovering: the refusal joins that recovery, so the SDR restart stays available.
    h.playback.recover('s1');
    expect(await h.playback.hdrRefused('s1', 0)).toBe('recovered');
    await h.advance(1_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    expect(await h.playback.hdrRefused('s2', 0)).toBe('restarted');
    await h.advance(2_000);
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].client.hdr).toEqual([]);
    // The live owner hands back this watch's own replacement session: still SDR, no second SDR restart.
    await h.playback.attach({ kind: 'channel', id: 'hdr-live' } as never, h.plan('s3'));
    await h.settle();
    expect(await h.playback.hdrRefused('s3', 0)).toBe('recovered');
    await h.advance(4_000);
    expect(h.requests.at(-1).client.hdr).toEqual([]);
    // A separate attachment to the same channel is a new playback: HDR again, with its own SDR restart.
    const attached = await h.playback.server.startPlayback({ channelId: 'hdr-live', client: hdrClient, idempotencyKey: 'new' });
    await h.playback.attach({ kind: 'channel', id: 'hdr-live' }, attached as PlaybackPlan);
    await h.settle();
    const before = h.requests.length;
    expect(await h.playback.hdrRefused(h.current(), 0)).toBe('restarted');
    await h.advance(8_000);
    expect(h.requests.length).toBe(before + 1);
    expect(h.requests.at(-1).client.hdr).toEqual([]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('withoutHDR mirrors the Apple TV SDR declaration and leaves an SDR declaration alone', () => {
  expect(withoutHDR({ ...hdrClient, dolbyVisionReshape: undefined } as never)).toMatchObject({ hdr: [], dolbyVisionProfiles: [], dolbyVisionReshape: ['5'] });
  const sdr = { ...hdrClient, hdr: [], dolbyVisionProfiles: [], dolbyVisionReshape: ['5'] } as ClientCapabilities;
  expect(withoutHDR(sdr)).toBe(sdr);
  const avc = { ...hdrClient, videoCodecs: ['h264'], dolbyVisionProfiles: [] } as unknown as ClientCapabilities;
  expect(withoutHDR(avc).dolbyVisionReshape).toBeUndefined();
});
