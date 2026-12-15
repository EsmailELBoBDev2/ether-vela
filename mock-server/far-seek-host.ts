import type { PlaybackPlan } from '../packages/protocol/types';

// Stand-in for a native decoder that cannot read a distant position on an original.
// The browser gate exercises the real native bridge, session commands and playback chrome.
export function installFarSeekHost() {
  type Command = { id: number; type: string; seconds?: number };
  const listeners = new Set<(event: { data: object }) => void>();
  const publish = (data: object) => queueMicrotask(() => {
    for (const listener of listeners) listener({ data });
  });
  let timer: number | undefined;
  let lastCommand = 0;
  let latest: PlaybackPlan | undefined;
  let position = 0;
  let reopens = 0;
  Object.defineProperty(window, '__VELA_WINDOWS__', { value: { version: 1 } });
  const chrome = (window as Window & { chrome?: object }).chrome ?? {};
  if (!('chrome' in window)) Object.defineProperty(window, 'chrome', { value: chrome });
  Object.defineProperty(chrome, 'webview', { value: {
    addEventListener: (_type: string, listener: (event: { data: object }) => void) => listeners.add(listener),
    removeEventListener: (_type: string, listener: (event: { data: object }) => void) => listeners.delete(listener),
    postMessage(message: { kind: string; id: string; requestId?: string; props?: { plan: PlaybackPlan; command?: Command } }) {
      if (message.kind === 'capabilities') publish({
        kind: 'capabilities', requestId: message.requestId, value: { mpv: { hdrDisplay: false, passthrough: [] } },
      });
      if (message.kind === 'dispose') { clearInterval(timer); timer = undefined; latest = undefined; }
      const plan = message.props?.plan;
      if (!plan) return;
      if (latest?.sessionId !== plan.sessionId || latest?.sourceGeneration !== plan.sourceGeneration) position = plan.positionSeconds;
      latest = plan;
      const emit = (event: string, value: object) => publish({ kind: 'event', id: message.id, event, value });
      const command = message.props?.command;
      if (command && command.id > lastCommand) {
        lastCommand = command.id;
        if (command.type === 'retry') document.documentElement.dataset.originalReopens = String(++reopens);
        if (command.type === 'seek' || command.type === 'seekBy') emit('session-command', {
          sessionId: plan.sessionId, command: { kind: 'seek', sourceGeneration: plan.sourceGeneration, seekGeneration: plan.seekGeneration,
            positionSeconds: (command.type === 'seekBy' ? position : 0) + (command.seconds ?? 0), idempotencyKey: 'far-seek' },
        });
      }
      timer ??= window.setInterval(() => {
        const plan = latest;
        if (!plan) return;
        const stalled = plan.selectedPathId === 'direct' && plan.positionSeconds >= 60;
        if (!stalled) position += 0.25;
        emit('snapshot', {
          sessionId: plan.sessionId, sourceGeneration: plan.sourceGeneration, seekGeneration: plan.seekGeneration,
          state: stalled ? 'buffering' : 'playing', videoPresented: !stalled,
          position, seekTarget: stalled ? plan.positionSeconds : null,
          bufferAheadSeconds: stalled ? 0 : 4, muted: true, duration: plan.durationSeconds,
        });
      }, 250);
    },
  } });
}
