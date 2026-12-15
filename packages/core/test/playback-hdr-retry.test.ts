import { expect, test } from 'bun:test';
import { intendsHDRDelivery, withoutHDR } from '../src/store/playback';
import type { ClientCapabilities, PlaybackPlan } from '../src/wire';
import { harness, hdrClient, ordinaryTrace, refusal, remoteHDR, scripts, type Path } from './playback-hdr-scripts';

test.each(scripts)('ordinary recovery parity / $event / $row', async script => {
  const baseline = await ordinaryTrace(script, false);
  expect(await ordinaryTrace(script, true)).toEqual(baseline);
});

const cases = [
  'eligible', 'switching', 'ineligible', 'fixed quality', 'pending quality', 'pending version',
  'version recovery', 'specific version', 'specific source', 'presented',
  'later load after presentation', 'SDR declaration', 'unknown delivery', 'SDR delivery', 'proven',
  'second attempt', 'next title', 'recorded auto', 'pending auto', 'pending adaptive', 'rejected pick',
  'accepted adaptive pick', 'DV profiles only',
];

test.each(cases.flatMap(row => ['adaptive', 'decoder', 'quiet'].map(trigger => ({ row, trigger }))))(
  '$trigger / $row', async ({ row, trigger }) => {
  const adaptive = trigger === 'adaptive';
  const quiet = trigger === 'quiet';
  const pendingQuality = ['pending quality', 'pending auto', 'pending adaptive'].includes(row);
  const take = ['eligible', 'later load after presentation', 'next title', 'rejected pick', 'accepted adaptive pick', 'DV profiles only'].includes(row) ||
    (['proven', 'specific version', 'specific source'].includes(row) && !quiet);
  const path = { ...remoteHDR, adaptive: adaptive || row === 'accepted adaptive pick', quality: row === 'unknown delivery' ? undefined :
    row === 'SDR delivery' ? { dynamicRange: 'sdr' } : remoteHDR.quality };
  const output = row === 'proven' ? 'hdrProven' : row === 'switching' ? null : row === 'ineligible' ? 'sdr' : 'hdrUnproven';
  const client = row === 'DV profiles only' ? { ...hdrClient, hdr: [] }
    : row === 'SDR declaration' ? withoutHDR(hdrClient) : hdrClient;
  const h = await harness(path, () => output, undefined, client);
  const pick = (idempotencyKey: string, pathId = 'f4k') => h.playback.command(h.current(), {
    kind: 'switch', pathId, atSeconds: 0, sourceGeneration: 0, seekGeneration: 0, idempotencyKey,
  }, 'viewer');
  const fire = async (expected: boolean) => {
    const plan = h.box.get().playback.plan!;
    const fact = { ...refusal(plan), eligible: row !== 'ineligible', switching: row === 'switching' };
    if (adaptive) {
      await h.playback.command(h.current(), { kind: 'prepare-fallback', maxBitrate: 20000000,
        sourceGeneration: 0, seekGeneration: 0, idempotencyKey: 'fallback' }, 'engine', undefined, fact);
    } else if (!quiet) {
      h.loading({ state: 'failed', failure: { kind: 'decoder' } });
      expect(h.playback.recoverDecoder(fact)).toBe(expected);
    }
    await h.advance(!quiet ? 2_000 : row === 'accepted adaptive pick' ? 32_000 : 22_000);
  };
  const hold = new AbortController();
  try {
    await h.playback.start({ kind: 'title', id: 'film',
      versionId: row === 'specific version' ? 'release' : undefined,
      mediaSourceId: row === 'specific source' ? 'source' : undefined });
    h.loading();
    if (row === 'second attempt' || row === 'next title') {
      await fire(true);
      expect(h.requests[1].client.hdr).toEqual([]);
      if (row === 'next title') {
        await h.playback.start({ kind: 'title', id: 'next' });
        expect(h.requests.at(-1).client.hdr).toEqual(hdrClient.hdr);
      }
      h.loading();
    }
    if (row === 'later load after presentation') {
      h.loading({ state: 'playing', videoPresented: true, position: 1 });
      h.playback.recover(h.current());
      await h.advance(3_000);
      h.loading();
    }
    if (row === 'SDR declaration') h.session.client = hdrClient;
    if (row === 'presented') h.loading({ state: 'buffering', videoPresented: true, position: 1 });
    if (row === 'fixed quality' || row === 'recorded auto') {
      const id = row === 'recorded auto' ? 'auto' : 'f4k';
      expect(await pick('fixed', id)).toBe(true);
      expect(h.box.get().playback.plan?.selectedPathId).toBe(id);
      // The server can move back to an adaptive master without clearing the viewer's recorded pick.
      if (adaptive && row === 'recorded auto') {
        await h.playback.refresh(h.current());
        expect(h.box.get().playback.plan?.selectedPathId).toBe(path.id);
      }
      expect(h.playback.hasFixedQuality).toBe(true);
      h.loading();
    }
    if (row === 'accepted adaptive pick') {
      expect(await pick('accepted', 'adaptive')).toBe(true);
      expect(h.box.get().playback.plan?.selectedPathId).toBe('adaptive');
      expect(h.playback.hasFixedQuality).toBe(false);
      h.loading();
    }
    if (row === 'rejected pick') expect(await pick('reject', 'auto')).toBe(false);
    if (row === 'version recovery') h.playback.holdVersionRecovery(h.current(), hold.signal);
    const pending = row === 'pending quality' ? pick('pending')
      : row === 'pending auto' ? pick('pending', 'auto')
      : row === 'pending adaptive' ? pick('pending', 'adaptive')
      : row === 'pending version' ? h.playback.switchVersion(h.current(), 'release') : undefined;
    await h.settle();
    const before = h.requests.length;
    await fire(take || pendingQuality);
    const restart = take || (quiet || (adaptive && row !== 'fixed quality' && !pendingQuality)) && row !== 'version recovery';
    expect(h.requests.length).toBe(before + Number(restart));
    if (restart) {
      expect(h.requests.at(-1).client.hdr).toEqual(take || row === 'second attempt' ? [] : hdrClient.hdr);
      if (row === 'DV profiles only') expect(h.requests.at(-1).client.dolbyVisionProfiles).toEqual([]);
      if (row === 'fixed quality' || row === 'recorded auto') expect(h.playback.hasFixedQuality).toBe(true);
      if (row === 'specific version') expect(h.requests.at(-1).versionId).toBe('release');
      if (row === 'specific source') expect(h.requests.at(-1).mediaSourceId).toBe('source');
    }
    if (!quiet) expect(h.asked()).toBe(0);
    hold.abort();
    h.release();
    await pending;
    if (pendingQuality && !quiet) {
      expect(h.box.get().playback.plan?.selectedPathId).toBe(row === 'pending auto' ? 'auto' : row === 'pending adaptive' ? 'adaptive' : 'f4k');
      expect(h.requests).toHaveLength(before);
    }
    await h.playback.stop();
  } finally { hold.abort(); h.release(); h.restore(); }
});

test.each(['decoder', 'quiet'])('%s / an engine switch is not a pending viewer pick', async trigger => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' });
    h.loading();
    const pending = h.playback.command(h.current(), { kind: 'switch', pathId: 'auto', atSeconds: 0,
      sourceGeneration: 0, seekGeneration: 0, idempotencyKey: 'pending' }, 'engine');
    await h.settle();
    if (trigger === 'decoder') expect(h.playback.recoverDecoder(refusal(h.box.get().playback.plan!))).toBe(true);
    await h.advance(trigger === 'quiet' ? 12_000 : 2_000);
    expect(h.requests[1].client.hdr).toEqual([]);
    h.release();
    await pending;
    await h.playback.stop();
  } finally { h.release(); h.restore(); }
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

test('a proven HDR output keeps HDR on a quiet start and on the next title', async () => {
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

test('a late frame cannot cancel the recovery already taken at the quiet deadline', async () => {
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
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual([]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a replacement watch ignores the previous recovery sample', async () => {
  let answer!: (unproven: boolean) => void;
  const h = await harness(remoteHDR, () => 'hdrUnproven', () => new Promise(resolve => { answer = resolve; }));
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    await h.advance(10_500);
    expect(h.asked()).toBe(1);
    await h.playback.start({ kind: 'title', id: 'next' });
    answer(true);
    await h.settle();
    h.playback.recover(h.current());
    await h.advance(2_000);
    expect(h.requests.map(request => request.titleId)).toEqual(['film', 'next', 'next']);
    expect(h.requests[2].client.hdr).toEqual(hdrClient.hdr);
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
    expect(h.playback.recoverDecoder(refusal(h.plan('other')))).toBe(false);
    expect(h.playback.recoverDecoder(refusal(h.plan('s1')))).toBe(true);
    // The same report again, while that restart is under way: ordinary recovery, which is already running.
    expect(h.playback.recoverDecoder(refusal(h.plan('s1')))).toBe(false);
    await h.advance(1_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual([]);
    expect(h.requests[1].positionSeconds).toBe(42);
    // A second terminal failure is left to the player UI.
    expect(h.playback.recoverDecoder(refusal(h.plan(h.current())))).toBe(false);
    await h.advance(2_000);
    expect(h.requests).toHaveLength(2);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a stale refusal (old source generation, or after the picture appeared) starts nothing', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' } as never);
    h.loading();
    expect(h.playback.recoverDecoder({ ...refusal(h.plan('s1')), sourceGeneration: 7 })).toBe(false);
    h.playback.snapshot({ sessionId: 's1', live: null, position: 1, state: 'playing', videoPresented: true } as never);
    expect(h.playback.recoverDecoder(refusal(h.plan('s1')))).toBe(false);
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
    expect(h.playback.recoverDecoder(refusal(h.plan('s1')))).toBe(true);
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
    // A refusal cannot consume the SDR restart while recovery is already under way.
    h.playback.recover('s1');
    expect(h.playback.recoverDecoder(refusal(h.plan('s1')))).toBe(false);
    await h.advance(1_000);
    expect(h.requests).toHaveLength(2);
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    expect(h.playback.recoverDecoder(refusal(h.plan('s2')))).toBe(true);
    await h.advance(2_000);
    expect(h.requests).toHaveLength(3);
    expect(h.requests[2].client.hdr).toEqual([]);
    // The live owner hands back this watch's own replacement session: still SDR, no second SDR restart.
    await h.playback.attach({ kind: 'channel', id: 'hdr-live' } as never, h.plan('s3'));
    await h.settle();
    expect(h.playback.recoverDecoder(refusal(h.plan('s3')))).toBe(false);
    await h.advance(4_000);
    expect(h.requests).toHaveLength(3);
    expect(h.requests.at(-1).client.hdr).toEqual([]);
    // A separate attachment to the same channel is a new playback: HDR again, with its own SDR restart.
    const attached = await h.playback.server.startPlayback({ channelId: 'hdr-live', client: hdrClient, idempotencyKey: 'new' });
    await h.playback.attach({ kind: 'channel', id: 'hdr-live' }, attached as PlaybackPlan);
    await h.settle();
    const before = h.requests.length;
    expect(h.playback.recoverDecoder(refusal(h.plan(h.current())))).toBe(true);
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

test.each(['switch', 'prepare-fallback'] as const)('adaptive %s restarts in SDR on a matching display refusal', async kind => {
  const h = await harness({ ...remoteHDR, adaptive: true }, () => 'hdrProven');
  try {
    await h.playback.start({ kind: 'title', id: 'film', positionSeconds: 42 });
    h.loading();
    const fact = refusal(h.box.get().playback.plan!);
    const command = kind === 'switch' ? { kind, pathId: 'f4k', atSeconds: 42 } : { kind, maxBitrate: 20000000 };
    await h.playback.command(h.current(), { ...command, sourceGeneration: 0, seekGeneration: 0,
      idempotencyKey: 'fallback' }, 'engine', undefined, fact);
    await h.advance(999);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests[1].client.hdr).toEqual([]);
    expect(h.requests[1].positionSeconds).toBe(42);
    expect(h.asked()).toBe(0);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a late quiet sample cannot delay recovery or change another request', async () => {
  let answer!: (unproven: boolean) => void;
  const h = await harness(remoteHDR, () => 'hdrUnproven', () => new Promise(resolve => { answer = resolve; }));
  try {
    await h.playback.start({ kind: 'title', id: 'film' });
    h.loading();
    await h.advance(10_000);
    expect(h.box.get().playback.phase).toBe('preparing');
    await h.advance(1000);
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    answer(true);
    await h.settle();
    h.playback.recover(h.current());
    await h.advance(3000);
    expect(h.requests[2].client.hdr).toEqual(hdrClient.hdr);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a terminal refusal cannot spend an exhausted restart budget', async () => {
  const h = await harness(remoteHDR, () => 'hdrProven');
  try {
    await h.playback.start({ kind: 'title', id: 'film' });
    for (let i = 0; i < 2; i++) {
      h.playback.recover(h.current());
      await h.advance(1000);
    }
    expect(h.requests).toHaveLength(3);
    const fact = refusal(h.box.get().playback.plan!);
    h.loading({ state: 'failed', failure: { kind: 'decoder' } });
    expect(h.playback.recoverDecoder(fact)).toBe(false);
    await h.advance(2000);
    expect(h.requests).toHaveLength(3);
    expect(h.box.get().playback.phase).toBe('playing');
    await h.playback.stop();
  } finally { h.restore(); }
});

test('a forwarded switch spends no SDR restart and a fresh terminal refusal can still take it', async () => {
  const h = await harness(remoteHDR, () => 'hdrProven');
  try {
    await h.playback.start({ kind: 'title', id: 'film', positionSeconds: 42 });
    const first = refusal(h.box.get().playback.plan!);
    await h.playback.command(h.current(), { kind: 'switch', pathId: 'f4k', atSeconds: 42,
      sourceGeneration: 0, seekGeneration: 0, idempotencyKey: 'fallback' }, 'engine', undefined, first);
    expect(h.box.get().playback.plan?.selectedPathId).toBe('f4k');
    expect(h.playback.recoverDecoder(first)).toBe(false);
    expect(h.playback.recoverDecoder(refusal(h.box.get().playback.plan!))).toBe(true);
    await h.advance(1000);
    expect(h.requests.map(r => r.client.hdr)).toEqual([hdrClient.hdr, []]);
    await h.playback.stop();
  } finally { h.restore(); }
});

test('the admitted version releases its first-frame hold and stops HDR before replaying the previous version in SDR', async () => {
  const h = await harness(remoteHDR, () => 'hdrUnproven');
  const hold = new AbortController();
  try {
    await h.playback.start({ kind: 'title', id: 'film', versionId: 'previous-sdr-release' });
    h.loading({ state: 'playing', videoPresented: true, position: 2 });
    const original = h.box.get().playback.plan!;
    h.playback.holdVersionRecovery(h.current(), hold.signal, plan => {
      if (plan.sourceGeneration !== 1) return undefined;
      hold.abort();
      return { rollbackVersion: 'previous-sdr-release' };
    });
    h.admitVersion({ ...original, revision: 2, sourceGeneration: 1, selectedVersionId: 'hdr-release', positionSeconds: 2 });
    await h.playback.switchVersion(h.current(), 'hdr-release', 2, hold.signal);
    const admitted = h.box.get().playback.plan!;
    expect(admitted.selectedVersionId).toBe('hdr-release');
    expect(h.playback.recoverDecoder(refusal(original))).toBe(false);
    expect(h.playback.recoverDecoder(refusal(admitted))).toBe(true);
    await h.settle();
    expect(hold.signal.aborted).toBe(true);
    expect(h.stops).toEqual([{ sessionId: 's1', generation: 1 }]);
    await h.advance(999);
    expect(h.requests).toHaveLength(1);
    await h.advance(1);
    expect(h.requests[1]).toMatchObject({ versionId: 'previous-sdr-release', positionSeconds: 2, client: { hdr: [] } });
    expect(h.box.get().playback.phase).toBe('playing');
    expect(h.stops).toHaveLength(1);
    await h.playback.stop();
  } finally { hold.abort(); h.restore(); }
});

test('a remembered Apple TV refusal suppresses HDR on a different title until the output changes', async () => {
  let output: 'sdrRefused' | 'hdrUnproven' = 'sdrRefused';
  const h = await harness(remoteHDR, () => output);
  try {
    await h.playback.start({ kind: 'title', id: 'film' });
    expect(h.requests[0].client.hdr).toEqual([]);
    output = 'hdrUnproven';
    await h.playback.start({ kind: 'title', id: 'next' });
    expect(h.requests[1].client.hdr).toEqual(hdrClient.hdr);
    await h.playback.stop();
  } finally { h.restore(); }
});
