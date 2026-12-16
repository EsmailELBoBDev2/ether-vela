import { expect, test } from 'bun:test';
import { displayLimit } from '../src/display-limit';
import { Playback, initialPlayback } from '../src/store/playback';
import type { Session } from '../src/store/session';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { PlaybackPlan, PlaybackRequest } from '../src/wire';

const display = { width: 1920, height: 1080, hdrSupported: false, hdrActive: false, matchDynamicRange: false };
const plan: PlaybackPlan = {
  sessionId: 'media', revision: 1, sourceGeneration: 1, seekGeneration: 1, state: 'ready', positionSeconds: 0, titleId: 'movie',
  selectedPathId: 'primary', audioTracks: [], subtitleTracks: [], selectedSubtitleTrackId: null,
  chapters: [], fallback: { state: 'unsupported' },
  paths: [{ id: 'primary', kind: 'remux', transport: 'hls', mimeType: 'application/x-mpegURL',
    readiness: 'ready', url: 'https://example.invalid/hls', qualities: [], boundaries: [],
    originalVideo: { width: 3840, height: 2160, colorTransfer: 'smpte2084' } }],
};

test('automatic playback caps an oversized HDR source on an SDR display', () => {
  expect(displayLimit(display, plan, false)).toEqual({ maxWidth: 1920, maxHeight: 1080, maxBitrate: 10_000_000 });
});

test('an HDR-capable display in SDR stays capped unless matching will enable HDR', () => {
  const capable = { ...display, hdrSupported: true };
  expect(displayLimit(capable, plan, false)?.maxHeight).toBe(1080);
  expect(displayLimit({ ...capable, matchDynamicRange: true }, plan, false)).toBeNull();
  expect(displayLimit({ ...capable, hdrActive: true }, plan, false)).toBeNull();
  expect(displayLimit({ ...display, matchDynamicRange: true }, plan, false)?.maxHeight).toBe(1080);
});

test('an explicit pick or a remembered pick gets no cap', () => {
  expect(displayLimit(display, plan, true)).toBeNull();
  expect(displayLimit(display, { ...plan, rememberedChoice: { scope: 'title', active: true, label: '4K' } }, false)).toBeNull();
});

test('missing output or source facts leave playback unchanged', () => {
  expect(displayLimit(undefined, plan, false)).toBeNull();
  expect(displayLimit({ ...display, width: 0 }, plan, false)).toBeNull();
  expect(displayLimit(display, { ...plan, paths: [{ ...plan.paths[0]!, originalVideo: undefined }] }, false)).toBeNull();
});

test('SDR and HDR already within the display box get no cap', () => {
  const withVideo = (originalVideo: typeof plan.paths[number]['originalVideo']): PlaybackPlan =>
    ({ ...plan, paths: [{ ...plan.paths[0]!, originalVideo }] });
  expect(displayLimit(display, withVideo({ width: 3840, height: 2160, colorTransfer: 'bt709' }), false)).toBeNull();
  expect(displayLimit(display, withVideo({ width: 1920, height: 800, colorTransfer: 'smpte2084' }), false)).toBeNull();
});

test('a remux can use the playing version facts when the server omits stream dimensions', () => {
  expect(displayLimit(display, {
    ...plan, playingVersionId: 'actual-release',
    paths: [{ ...plan.paths[0]!, originalVideo: undefined }],
    versions: [{ id: 'actual-release', label: 'UHD', recommended: true, resolution: '4K', dynamicRange: 'hdr10', availability: 'instant' }],
  }, false)?.maxHeight).toBe(1080);
});


test('Watch stops the provisional plan and negotiates a capped plan before presenting it', async () => {
  const requests: PlaybackRequest[] = [];
  const stopped: string[] = [];
  const published: string[] = [];
  const replacement = { ...plan, sessionId: 'capped' };
  const adapter = {
    startPlayback: async (request: PlaybackRequest) => {
      requests.push(request);
      return request.client.maxWidth ? replacement : plan;
    },
    command: async (id: string, command: { kind: string }) => {
      if (command.kind === 'stop') stopped.push(id);
      return plan;
    },
    sessionSnapshot: () => new Promise<never>(() => {}),
  };
  const session = {
    epoch: 0, onReset() {}, ready: async () => ({ adapter, plan: (plan: PlaybackPlan) => plan }),
    negotiate: async () => {}, client: {}, playbackDisplay: async () => display,
  } as unknown as Session;
  const box = new StateBox({ playback: initialPlayback } as VelaState);
  const playback = new Playback(box, session, () => {}, () => {});
  const unsubscribe = box.subscribe(() => {
    const id = box.get().playback.plan?.sessionId;
    if (id) published.push(id);
  });
  try {
    await playback.start({ kind: 'title', id: 'movie', positionSeconds: 30 });
    expect(requests.map(request => request.client.maxWidth)).toEqual([undefined, 1920]);
    expect(requests.map(request => request.positionSeconds)).toEqual([30, 30]);
    expect(requests[0]?.idempotencyKey).not.toBe(requests[1]?.idempotencyKey);
    expect(stopped).toEqual(['media']);
    expect([...new Set(published)]).toEqual(['capped']);
    expect(box.get().playback.plan?.sessionId).toBe('capped');
    expect(playback.hasAutomaticDisplayLimit('capped')).toBe(true);
  } finally {
    unsubscribe();
    await playback.stop();
  }
});
