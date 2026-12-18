import { expect, test } from 'bun:test';
import { createHostContext } from '../web/engine/host/context';
import { adaptiveVodSnapshot, recoverPlayback } from '../web/engine/host/recovery';
import type { Source } from '../web/engine/model';
import { PlaybackFault, SegmentPipeline } from '../web/engine/pipeline';

test('adaptive recovery retains the error-time buffer and rungs across source teardown', async () => {
  const previous = globalThis.HTMLDivElement;
  class Div {}
  globalThis.HTMLDivElement = Div as typeof HTMLDivElement;
  const warn = console.warn;
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const events = new EventTarget();
  const reports: unknown[] = [];
  events.addEventListener('vela:playback-recovery', event => reports.push((event as CustomEvent).detail));
  Object.defineProperty(globalThis, 'window', { configurable: true, value: events });
  const warnings: unknown[][] = [];
  try {
    const video = { parentElement: new Div(), currentTime: 494.85, readyState: 4, videoWidth: 1280, videoHeight: 720,
      buffered: { length: 2, start: (i: number) => [480, 496][i]!, end: (i: number) => [495.9, 504][i]! } };
    const host = createHostContext(video as never, () => {}, video as never, true, undefined, {} as never);
    clearInterval(host.lifecycle.timer);
    host.lifecycle.timer = undefined;
    host.session.controller.start('vod', 1, 1);
    host.media.source = { id: 'seed', delivery: 'hls', adaptive: true } as Source;
    host.media.backend = 'mse';
    host.watchdog.everPlayed = true;
    const pipeline = new SegmentPipeline(video as never, () => {}, () => {});
    host.media.pipeline = pipeline;
    pipeline.adaptiveVod = true;
    const current = { id: '720', height: 720, bandwidth: 5e6, copyRung: false };
    const choice = { id: '1080', height: 1080, bandwidth: 12e6, copyRung: false };
    pipeline.current = { ...current, url: '/low', mime: 'video/mp4' };
    pipeline.lastAbrChoice = { ...choice, url: '/high', mime: 'video/mp4' };
    pipeline.lastAppended = { sequence: 3, rendition: '720', start: 492, timestampOffset: 480 };
    const snapshot = adaptiveVodSnapshot(host);
    host.media.pipeline = undefined;
    video.readyState = video.buffered.length = video.videoHeight = 0;
    expect(adaptiveVodSnapshot(host)?.current).toBeNull();
    console.warn = (...args) => { warnings.push(args); };
    const recovery = recoverPlayback(host, new PlaybackFault('SourceBuffer rejected media', 'decoder'),
      host.session.controller.token(), snapshot);
    host.session.controller.cancel();
    await recovery;
    expect(reports).toEqual([{
      sessionId: 'vod', delivery: 'hls', phase: 'recovering', error: { class: 'decoder', message: 'Media recovery (decoder)' },
      readyState: 4,
      renditions: {
        current, lastAbrChoice: choice, lastAppended: { sequence: 3, rendition: '720', start: 492, timestampOffset: 480 },
        videoWidth: 1280, videoHeight: 720, currentTime: 494.85,
        buffered: [{ start: 480, end: 495.9 }, { start: 496, end: 504 }],
      },
    }]);
    expect(warnings[0]?.[0]).toBe('adaptive VOD recovery');
    expect(JSON.parse(String(warnings[0]?.[1]))).toMatchObject({
      kind: 'decoder', message: 'SourceBuffer rejected media', current, lastAbrChoice: choice,
      lastAppended: { sequence: 3, rendition: '720', start: 492, timestampOffset: 480 },
      readyState: 4, videoWidth: 1280, videoHeight: 720, currentTime: 494.85,
      buffered: [{ start: 480, end: 495.9 }, { start: 496, end: 504 }],
    });
  } finally {
    console.warn = warn;
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    if (previous) globalThis.HTMLDivElement = previous;
    else Reflect.deleteProperty(globalThis, 'HTMLDivElement');
  }
});
