import { mock } from 'bun:test';
import { createElement } from 'react';
import type { Vela } from '@vela/core';
import { VelaProvider } from '@vela/core/react';
import type { DisplayRefusal, VelaPlayerProps } from '@vela/player-api';

mock.module('react-native', () => ({ AppState: { currentState: 'active' }, Platform: { OS: 'ios', isTV: true } }));
const { renderToString } = require('react-dom/server');
const { usePlaybackSession } = await import('../../src/widgets/player/session');

const displayRefusal: DisplayRefusal = {
  sessionId: 'watch', sourceGeneration: 2, seekGeneration: 3, revision: 4, pathId: 'master',
  hasSource: true, code: -11868, eligible: true, switching: false,
};

function session() {
  const target = { kind: 'title' as const, id: 'film' };
  const { sessionId, sourceGeneration, seekGeneration, revision, pathId } = displayRefusal;
  const plan = { sessionId, sourceGeneration, seekGeneration, revision, selectedPathId: pathId,
    paths: [{ id: pathId, transport: 'hls', adaptive: true }], audioTracks: [], subtitleTracks: [] };
  const state = { playback: { target, sessionId, phase: 'playing', plan }, titles: {}, playerSettings: { seekBack: 10, seekForward: 10 } };
  const playback = {
    openingSelection: () => ({ openingBudget: 0 }),
    audioShapingPaths: () => ({ nightMode: 'unavailable', dialogueBoost: 'unavailable', loudness: 'unavailable' }),
    recoverDecoder: mock<Vela['playback']['recoverDecoder']>(() => true),
    recordPlayerFailure: mock<Vela['playback']['recordPlayerFailure']>(() => {}),
    command: mock<Vela['playback']['command']>(async () => false),
  };
  const vela = { getState: () => state, playback } as unknown as Vela;
  // Capture the actual view callbacks without starting a watch in a mount effect.
  let view!: VelaPlayerProps;
  function Player() {
    view = usePlaybackSession(target).view;
    return null;
  }
  renderToString(createElement(VelaProvider, { vela }, createElement(Player)));
  return { view, playback };
}

const { view, playback } = session();
const { sessionId, sourceGeneration, seekGeneration } = displayRefusal;
const command = { kind: 'switch' as const, pathId: 'fallback', atSeconds: 42, sourceGeneration, seekGeneration, idempotencyKey: 'switch' };
if (process.argv[2] === 'decoder') {
  view.onError!({ kind: 'decoder', message: 'No playable path', recoverable: false, displayRefusal });
} else {
  view.onSessionCommand!({ sessionId, command, displayRefusal });
}
console.log(JSON.stringify({ displayRefusal, command, decoder: playback.recoverDecoder.mock.calls, commands: playback.command.mock.calls }));
