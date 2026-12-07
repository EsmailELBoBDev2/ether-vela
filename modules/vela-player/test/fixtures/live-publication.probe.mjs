import { expect, spyOn, test } from 'bun:test';
import { checkLivePublication } from '../../web/engine/core/live-session';
import { playCore } from '../../web/engine/core/transport';

test('resuming live playback inside the DVR window gives publication a fresh deadline', async () => {
  const clock = spyOn(performance, 'now').mockReturnValue(20_000);
  const audio = Promise.withResolvers();
  const context = {
    session: { source: { kind: 'hls', live: {}, segments: { liveWindow: { start: 0 } }, audio: { play: () => audio.promise } }, audio: {} },
    decode: { lastPresentationAt: 500, epoch: { started: true } },
    intent: { playing: false },
    clock: { time: () => 1_000_000, setPlaying() {} },
    scheduler: { setPreview() {}, start() {} },
    lifecycle: { state: 'paused' },
  };
  try {
    checkLivePublication(context);
    const resumed = playCore(context);
    try {
      expect(context.decode.lastPresentationAt).toBe(20_000);
      checkLivePublication(context);
      expect(context.lifecycle.state).toBe('paused');
    } finally {
      context.lifecycle.closed = true;
      audio.resolve();
      await resumed;
    }
  } finally {
    clock.mockRestore();
  }
});
