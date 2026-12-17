// Vega remote input adapter: supplies TVEventHandler.addListener (expected by shared focus and
// shortcut hooks) and normalizes Vega HWEvent key names and held-key repeats to the shared TV
// remote contract (single tap on release, long<Dir> press/release while held).

export interface VegaHWEvent {
  eventType: string;
  eventKeyAction?: number;
  eventId?: number | string;
  tag?: number;
  body?: unknown;
  [key: string]: unknown;
}

const TYPE_MAP: Record<string, string> = {
  playpause: 'playPause',
  play_pause: 'playPause',
  skip_forward: 'fastForward',
  skip_backward: 'rewind',
  fast_forward: 'fastForward',
  channel_up: 'channelUp',
  channel_down: 'channelDown',
  long_up: 'longUp',
  long_down: 'longDown',
  long_left: 'longLeft',
  long_right: 'longRight',
  long_select: 'longSelect',
};

const DIRECTION_LONG: Record<string, string> = {
  up: 'longUp',
  down: 'longDown',
  left: 'longLeft',
  right: 'longRight',
};

const REPEAT_TRANSPORT = new Set(['rewind', 'fastForward']);

export function normalizeVegaEventType(type: string): string {
  return TYPE_MAP[type] ?? TYPE_MAP[type.toLowerCase()] ?? type;
}

export interface KeyNormalizerOptions {
  emit(event: VegaHWEvent): void;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
  setIntervalTimer?: (fn: () => void, ms: number) => unknown;
  clearIntervalTimer?: (id: unknown) => void;
  holdDelayMs?: number;
  repeatIntervalMs?: number;
}

export interface VegaKeyNormalizer {
  handle(event: VegaHWEvent, foreground?: boolean): void;
  background(): void;
  reset(): void;
}

interface HeldKey {
  timer?: unknown;
  interval?: unknown;
  held: boolean;
  emitted: boolean;
  lastEvent: VegaHWEvent;
}

/**
 * Translates Vega's press (eventKeyAction=0) / release (eventKeyAction=1) stream into the shared
 * TV remote contract:
 * - Short directional press: emits `{ eventType: dir, eventKeyAction: 1 }` on release.
 * - Held directional press (repeat down or held >= holdDelayMs): emits `{ eventType: 'long<Dir>',
 *   eventKeyAction: 0 }` when hold engages and `{ eventType: 'long<Dir>', eventKeyAction: 1 }` on
 *   release, suppressing the trailing tap.
 * - Held transport seek (`rewind` / `fastForward`): repeats `{ eventKeyAction: 1 }` while held.
 * - All other keys pass through with normalized `eventType`.
 */
export function createVegaKeyNormalizer({
  emit,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = id => clearTimeout(id as ReturnType<typeof setTimeout>),
  setIntervalTimer = (fn, ms) => setInterval(fn, ms),
  clearIntervalTimer = id => clearInterval(id as ReturnType<typeof setInterval>),
  holdDelayMs = 320,
  repeatIntervalMs = 220,
}: KeyNormalizerOptions): VegaKeyNormalizer {
  const active = new Map<string, HeldKey>();
  const interrupted = new Map<string, VegaHWEvent['eventId']>();

  const clearEntry = (key: string, entry: HeldKey) => {
    if (entry.timer !== undefined) clearTimer(entry.timer);
    if (entry.interval !== undefined) clearIntervalTimer(entry.interval);
    active.delete(key);
  };

  const engageDirectionHold = (dir: string, entry: HeldKey) => {
    if (entry.held) return;
    entry.held = true;
    if (entry.timer !== undefined) {
      clearTimer(entry.timer);
      entry.timer = undefined;
    }
    emit({ ...entry.lastEvent, eventType: DIRECTION_LONG[dir]!, eventKeyAction: 0 });
  };

  const engageTransportRepeat = (key: string, entry: HeldKey) => {
    if (entry.held) return;
    entry.held = true;
    entry.emitted = true;
    if (entry.timer !== undefined) {
      clearTimer(entry.timer);
      entry.timer = undefined;
    }
    emit({ ...entry.lastEvent, eventType: key, eventKeyAction: 1 });
    entry.interval = setIntervalTimer(() => {
      emit({ ...entry.lastEvent, eventType: key, eventKeyAction: 1 });
    }, repeatIntervalMs);
  };

  return {
    handle(raw, foreground = true) {
      if (!raw || typeof raw.eventType !== 'string') return;
      const eventType = normalizeVegaEventType(raw.eventType);
      const event: VegaHWEvent = eventType === raw.eventType ? raw : { ...raw, eventType };
      const action = raw.eventKeyAction;
      // An inactive release still ends the interrupted press. Without IDs only
      // that up can distinguish a fresh down from a repeat after resuming.
      if (!foreground && action !== 1) return;
      if (interrupted.has(eventType)) {
        const id = interrupted.get(eventType);
        if (REPEAT_TRANSPORT.has(eventType)) {
          interrupted.delete(eventType);
          if (action === 1) return;
        } else if (id == null || event.eventId == null || id === event.eventId) {
          if (action === 1) interrupted.delete(eventType);
          return;
        } else if (action === 1 && active.get(eventType)?.lastEvent.eventId !== event.eventId) {
          return;
        }
      }
      if (!foreground) return;

      if (eventType in DIRECTION_LONG) {
        if (action === 0) {
          const existing = active.get(eventType);
          if (existing) {
            existing.lastEvent = event;
            engageDirectionHold(eventType, existing);
            return;
          }
          const entry: HeldKey = { held: false, emitted: false, lastEvent: event };
          entry.timer = setTimer(() => engageDirectionHold(eventType, entry), holdDelayMs);
          active.set(eventType, entry);
          return;
        }
        if (action === 1) {
          const existing = active.get(eventType);
          if (existing) {
            const wasHeld = existing.held;
            clearEntry(eventType, existing);
            if (wasHeld) {
              emit({ ...event, eventType: DIRECTION_LONG[eventType]!, eventKeyAction: 1 });
              return;
            }
          }
          emit(event);
          return;
        }
      }

      if (REPEAT_TRANSPORT.has(eventType)) {
        if (action === 0) {
          const existing = active.get(eventType);
          if (existing) {
            existing.lastEvent = event;
            engageTransportRepeat(eventType, existing);
            return;
          }
          const entry: HeldKey = { held: false, emitted: false, lastEvent: event };
          entry.timer = setTimer(() => engageTransportRepeat(eventType, entry), holdDelayMs);
          active.set(eventType, entry);
          return;
        }
        if (action === 1) {
          const existing = active.get(eventType);
          if (existing) {
            const alreadyEmitted = existing.emitted;
            clearEntry(eventType, existing);
            if (alreadyEmitted) return;
          }
          emit(event);
          return;
        }
      }

      emit(event);
    },

    background() {
      // The player ends its own hold on background. Do not synthesize a release first.
      for (const [key, entry] of active) {
        interrupted.set(key, entry.lastEvent.eventId);
        clearEntry(key, entry);
      }
    },

    reset() {
      for (const [key, entry] of [...active.entries()]) {
        const wasHeld = entry.held;
        if (key in DIRECTION_LONG) interrupted.set(key, entry.lastEvent.eventId);
        clearEntry(key, entry);
        if (wasHeld && key in DIRECTION_LONG) {
          emit({ ...entry.lastEvent, eventType: DIRECTION_LONG[key]!, eventKeyAction: 1 });
        }
      }
    },
  };
}
