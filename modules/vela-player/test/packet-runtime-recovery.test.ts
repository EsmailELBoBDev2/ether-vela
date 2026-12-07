import { expect, test } from 'bun:test';
import { createHostContext } from '../web/engine/host/context';
import { activatePacketRuntime } from '../web/engine/host/packet-runtime';
import { readRetries } from '../web/engine/host/recovery';
import type { EngineEvent, Source } from '../web/engine/model';
import type { OriginalBackend, OriginalRuntimeOptions } from '../web/engine/universal/loader';

test('the packet runtime defers failure to the host and a classified read fault enters the retry budget', async () => {
  const previous = globalThis.HTMLDivElement;
  class Div {}
  globalThis.HTMLDivElement = Div as typeof HTMLDivElement;
  try {
    const events: EngineEvent[] = [];
    const readout = { state: 'loading' };
    let runtimeOptions!: OriginalRuntimeOptions;
    const runtime = (options: OriginalRuntimeOptions) => ({
      readout,
      pause() {},
      async dispose() {},
      audioTrackIds: [],
      async open() {
        runtimeOptions = options;
        readout.state = 'failed';
        // The core publishes this state before calling its typed failure handler.
        options.onEvent({ type: 'statechange' });
      },
    }) as unknown as OriginalBackend;
    const video = { parentElement: new Div(), readyState: 0, buffered: { length: 0 }, pause() {}, removeAttribute() {}, load() {} };
    const host = createHostContext(video as never, event => events.push(event), video as never,
      true, undefined, { create: async (options: OriginalRuntimeOptions) => runtime(options) } as never);
    clearInterval(host.lifecycle.timer);
    host.lifecycle.timer = undefined;
    host.session.controller.start('live', 1, 1);
    host.playback.status = 'loading';
    host.telemetry.lastObservation = -Infinity;
    const source = { id: 'stream', url: 'https://media.example/playlist.m3u8', delivery: 'hls' } as Source;
    host.media.source = source;
    await activatePacketRuntime(host, source, 0, host.session.controller.token());
    expect(host.playback.status).toBe('loading');
    expect(events.some(event => event.type === 'snapshot' && event.snapshot.state === 'failed')).toBe(false);

    try {
      runtimeOptions.onFailure('Media request interrupted', 0, { httpStatus: null, kind: 'network' });
      expect(readRetries.get(host)?.key).toBe('live:stream');
      expect(host.recovery.browserFallbacks.size).toBe(0);
    } finally {
      host.session.controller.cancel();
    }
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'HTMLDivElement');
    else globalThis.HTMLDivElement = previous;
  }
});
