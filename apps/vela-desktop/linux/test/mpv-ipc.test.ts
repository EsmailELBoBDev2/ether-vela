import { afterEach, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const { connect } = require('../mpv-ipc.js');

let cleanup = () => {};
afterEach(() => cleanup());

/** A player socket that answers only the commands `reply` accepts. */
async function player(reply: (command: string) => boolean, bindAfter = 0) {
  const folder = mkdtempSync(join(tmpdir(), 'mpv-ipc-'));
  const path = join(folder, 'ipc');
  const sockets: Socket[] = [];
  const server: Server = createServer(socket => {
    sockets.push(socket);
    socket.on('data', data => {
      for (const line of String(data).trim().split('\n')) {
        const { command, request_id } = JSON.parse(line);
        if (reply(command[0])) socket.write(`${JSON.stringify({ request_id, error: 'success', data: 7 })}\n`);
      }
    });
  });
  const listen = () => new Promise<void>(resolve => server.listen(path, resolve));
  if (bindAfter) setTimeout(listen, bindAfter);
  else await listen();
  cleanup = () => { for (const socket of sockets) socket.destroy(); server.close(); rmSync(folder, { recursive: true, force: true }); };
  return { ipc: await connect(path), hangUp: () => { for (const socket of sockets) socket.destroy(); } };
}
/** How a command ends, or "waiting" when it hasn't within half a second. */
const outcome = (command: Promise<unknown>) => Promise.race([
  command.then(String, (error: Error) => error.message),
  new Promise(resolve => setTimeout(resolve, 500, 'waiting')),
]);

test('commands after close fail at once, so later playback is not held up', async () => {
  const { ipc } = await player(command => command === 'get_property');
  expect(await outcome(ipc.command('get_property', 'volume'))).toBe('7');
  const open = outcome(ipc.command('stop'));
  ipc.close();
  expect(await open).toBe('Native player disconnected');
  await new Promise(resolve => setTimeout(resolve, 50)); // the socket has reported its close by now
  expect(await outcome(ipc.command('set_property', 'sub-pos', 90))).toBe('Native player disconnected');
});

test('commands after the player exits fail at once', async () => {
  const { ipc, hangUp } = await player(() => false);
  const open = outcome(ipc.command('stop'));
  hangUp();
  expect(await open).toBe('Native player disconnected');
  expect(await outcome(ipc.command('stop'))).toBe('Native player disconnected');
});

test('a player that opens its socket after it reports ready is still reached', async () => {
  const { ipc } = await player(command => command === 'get_property', 150);
  expect(await outcome(ipc.command('get_property', 'volume'))).toBe('7');
});

test('a player that never opens its socket fails the start and leaves the app running', () => {
  // Node, as in Electron: there an unhandled socket error ends the process.
  const script = `require(${JSON.stringify(join(__dirname, '..', 'mpv-ipc.js'))}).connect('/nonexistent/ipc', undefined, 100)
    .catch(error => setTimeout(() => console.log('caught ' + error.code), 50))`;
  const { stdout, status } = spawnSync('node', ['-e', script], { encoding: 'utf8' });
  expect([status, stdout.trim()]).toEqual([0, 'caught ENOENT']);
});
