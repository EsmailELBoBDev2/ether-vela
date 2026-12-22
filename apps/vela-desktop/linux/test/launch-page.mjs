// Waits for the packaged app's page over its debug port and checks what opened.
// Usage: node launch-page.mjs <port> <native: yes|no> <screenshot.png>
import { writeFile } from 'node:fs/promises';
const [port, native, shot] = process.argv.slice(2);
const deadline = Date.now() + 45_000;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function page() {
  while (Date.now() < deadline) {
    const targets = await fetch(`http://127.0.0.1:${port}/json`).then(reply => reply.json()).catch(() => []);
    const found = targets.find(target => target.type === 'page' && target.url.startsWith('vela-app://'));
    if (found) return found;
    await wait(250);
  }
  throw new Error('No Vela window opened');
}

const socket = new WebSocket((await page()).webSocketDebuggerUrl);
await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = () => reject(new Error('Debugger refused')); });
let id = 0;
const pending = new Map();
socket.onmessage = event => { const reply = JSON.parse(event.data); pending.get(reply.id)?.(reply); pending.delete(reply.id); };
const send = (method, params = {}) => new Promise(resolve => { pending.set(++id, resolve); socket.send(JSON.stringify({ id, method, params })); });
const read = async expression => (await send('Runtime.evaluate', { expression, returnByValue: true })).result?.result?.value;

// A new install opens on the welcome page, with no server yet.
const welcome = /Enter a server address/;
let text = '';
// load-guard.js reloads a page that opened without its preload, so read the text and the preload together.
const ready = 'typeof window.__VELA_DESKTOP__ === "undefined" ? "" : document.body?.innerText ?? ""';
while (Date.now() < deadline && !welcome.test(text)) { text = await read(ready) ?? ''; await wait(250); }
if (!welcome.test(text)) throw new Error(`Vela did not reach its welcome page: ${JSON.stringify(text.slice(0, 200))}`);
const hasNative = await read('typeof window.__VELA_NATIVE_PLAYER__ !== "undefined"');
const { result } = await send('Page.captureScreenshot', { format: 'png' });
if (result?.data) await writeFile(shot, Buffer.from(result.data, 'base64'));
socket.close();
if (hasNative !== (native === 'yes')) throw new Error(`Native player ${hasNative ? 'is on' : 'is off'}, expected ${native}`);
console.log(`opened at the welcome page, native player ${hasNative ? 'on' : 'off'}`);
