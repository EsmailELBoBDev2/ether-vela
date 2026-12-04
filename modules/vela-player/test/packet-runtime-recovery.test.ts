import { expect, test } from 'bun:test';
import { createHostContext } from '../web/engine/host/context';
import { activatePacketRuntime } from '../web/engine/host/packet-runtime';
import type { EngineEvent, Source } from '../web/engine/model';
import type { OriginalBackend, OriginalRuntimeOptions } from '../web/engine/universal/loader';

test('a decoder failure leaves the session open for the host to recover', async () => {
  const previous = globalThis.HTMLDivElement;
  class Div {}
  globalThis.HTMLDivElement = Div as typeof HTMLDivElement;
  try {
    const events: EngineEvent[] = [];
    const readout = { state: 'loading' };
    const runtime = (options: OriginalRuntimeOptions) => ({
      readout,
      pause() {},
      async open() {
        readout.state = 'failed';
        // The core publishes this state before calling its typed failure handler.
        options.onEvent({ type: 'statechange' });
      },
    }) as unknown as OriginalBackend;
    const video = { parentElement: new Div() };
    const host = createHostContext(video as never, event => events.push(event), video as never,
      true, undefined, { create: async (options: OriginalRuntimeOptions) => runtime(options) } as never);
    clearInterval(host.lifecycle.timer);
    host.lifecycle.timer = undefined;
    host.session.controller.start('live', 1, 1);
    host.playback.status = 'loading';
    host.telemetry.lastObservation = -Infinity;
    const source = { url: 'https://media.example/playlist.m3u8', delivery: 'hls' } as Source;
    await activatePacketRuntime(host, source, 0, host.session.controller.token());
    expect(host.playback.status).toBe('loading');
    expect(events.some(event => event.type === 'snapshot' && event.snapshot.state === 'failed')).toBe(false);
  } finally {
    if (previous === undefined) Reflect.deleteProperty(globalThis, 'HTMLDivElement');
    else globalThis.HTMLDivElement = previous;
  }
});
