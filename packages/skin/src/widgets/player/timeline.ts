// The playback source owns the pending remote seek. Button steps settle after
// a quiet period, while an explicitly grabbed timeline waits for Select.
const SETTLE_MS = 650;

type Preview = {
  position: number;
  windowStart: number;
  explicit: boolean;
  commit(offset: number): void;
  abandon(): void;
};

export function playbackTimeline() {
  let pending: Preview | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function take() {
    const preview = pending;
    pending = undefined;
    clearTimeout(timer);
    return preview;
  }

  function consume() {
    const preview = take();
    if (preview) preview.commit(preview.position - preview.windowStart);
  }

  return {
    offset: () => pending && pending.position - pending.windowStart,
    isScrubbing: () => pending?.explicit === true,
    preview(seconds: number, windowStart: number, commit: Preview['commit'], abandon: Preview['abandon'], explicit = false) {
      take();
      pending = { position: windowStart + seconds, windowStart, commit, abandon, explicit };
      if (!explicit) timer = setTimeout(consume, SETTLE_MS);
    },
    consume,
    discard(reason: 'abandon' | 'replace' = 'abandon') {
      const preview = take();
      if (reason === 'abandon') preview?.abandon();
    },
    finishHold() {
      if (pending?.explicit) take()?.abandon();
      else consume();
    },
  };
}

export type PlaybackTimeline = ReturnType<typeof playbackTimeline>;

export function scrubStep(from: number, delta: number, duration: number): number {
  return Math.max(0, Math.min(duration, from + delta));
}
