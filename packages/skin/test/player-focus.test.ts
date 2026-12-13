import { expect, test } from 'bun:test';

test('every listener of the shared player requests hears the outcomes until it unsubscribes', async () => {
  const { setPlayerFocusHost } = await import('../src/tv-focus');
  const { playerFocusRequests, onPlayerFocusOutcome } = await import('../src/widgets/player/player-focus');
  setPlayerFocusHost({ requestFocus: async () => 'granted' });
  const requests = playerFocusRequests();
  expect(playerFocusRequests()).toBe(requests);
  const heard: string[] = [];
  const stop = onPlayerFocusOutcome((target, outcome) => heard.push(`${target} ${outcome}`));
  requests.claim('player-scrub');
  await new Promise(resolve => setTimeout(resolve, 0));
  stop();
  requests.claim('player-toggle');
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(heard).toEqual(['player-scrub granted']);
});
