'use strict';
const net = require('node:net');
const readline = require('node:readline');
function open(socketPath, onEvent) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection(socketPath);
    const pending = new Map();
    let sequence = 0, closed = false;
    // Nothing answers after this, so a later command fails at once instead of holding the player's queue.
    const fail = () => { closed = true; for (const p of pending.values()) { clearTimeout(p.timer); p.reject(new Error('Native player disconnected')); } pending.clear(); };
    socket.on('error', reject);
    socket.on('close', fail);
    const lines = readline.createInterface({ input: socket });
    // readline repeats the socket's errors as its own. Unhandled, one would stop the whole app.
    lines.on('error', () => {});
    lines.on('line', line => {
      let reply; try { reply = JSON.parse(line); } catch { return; }
      if (reply.event) onEvent(reply);
      const p = pending.get(reply.request_id); if (!p) return;
      pending.delete(reply.request_id); clearTimeout(p.timer);
      reply.error === 'success' ? p.resolve(reply.data) : p.reject(new Error('Native command failed'));
    });
    socket.once('connect', () => resolve({
      command(...command) {
        return new Promise((resolve, reject) => {
          if (closed) { reject(new Error('Native player disconnected')); return; }
          const request_id = ++sequence;
          const timer = setTimeout(() => { pending.delete(request_id); reject(new Error('Native command timeout')); }, 5000);
          pending.set(request_id, { resolve, reject, timer });
          socket.write(JSON.stringify({ command, request_id }) + '\n');
        });
      },
      close() { fail(); socket.destroy(); },
    }));
  });
}
/** Connects to mpv's IPC socket. mpv opens it on a thread of its own, so it can appear after the helper reports ready. */
async function connect(socketPath, onEvent = () => {}, patience = 2000) {
  const deadline = Date.now() + patience;
  for (;;) {
    try { return await open(socketPath, onEvent); }
    catch (error) { if (!['ENOENT', 'ECONNREFUSED'].includes(error?.code) || Date.now() >= deadline) throw error; }
    await new Promise(resolve => setTimeout(resolve, 20));
  }
}
module.exports = { connect };
