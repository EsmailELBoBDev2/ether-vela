import { expect, test } from 'bun:test';
import { join } from 'node:path';

// Other skin tests mock only Platform. Keep the player's React Native exports in a separate process.
function handoff(event: 'decoder' | 'switch') {
  const result = Bun.spawnSync([process.execPath, join(import.meta.dir, 'fixtures/player-session-hdr.ts'), event]);
  expect(result.exitCode, result.stderr.toString()).toBe(0);
  return JSON.parse(result.stdout.toString());
}

test('the player hands a terminal decoder refusal to core', () => {
  const { displayRefusal, decoder, commands } = handoff('decoder');
  expect(decoder).toEqual([[displayRefusal]]);
  expect(commands).toEqual([]);
});

test('the player passes the display refusal alongside the engine switch', () => {
  const { displayRefusal, command, decoder, commands } = handoff('switch');
  // Neither a published seek nor a marked recovery comes with it.
  expect(commands).toEqual([[displayRefusal.sessionId, command, 'engine', null, displayRefusal, null, null]]);
  expect(decoder).toEqual([]);
});
