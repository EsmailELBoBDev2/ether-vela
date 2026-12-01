// Use the actual installed host and its bundled page. No server or media is needed.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const deadline = Date.now() + 60_000;
const output = process.argv[2];
let target;
let observed;
while (!target && Date.now() < deadline) {
  try {
    const response = await fetch('http://127.0.0.1:9222/json/list', { signal: AbortSignal.timeout(1000) });
    const pages = await response.json();
    observed = pages.map(({ type, url }) => ({ type, url }));
    target = pages.find(page => page.type === 'page' && page.url.startsWith('http://vela.localhost/vela/'));
  } catch (error) {
    observed = error.cause?.message ?? error.message;
  }
  if (!target) await delay(500);
}
assert.ok(target, `Vela WebView2 did not navigate to the bundled page: ${JSON.stringify(observed)}`);

const watchdog = setTimeout(() => {
  console.error('Timed out waiting for WebView2 DevTools');
  process.exit(1);
}, 30_000);
const socket = new WebSocket(target.webSocketDebuggerUrl);
try {
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', reject, { once: true });
  });

  let id = 0;
  function send(method, params = {}) {
    const requestId = ++id;
    return new Promise((resolve, reject) => {
      const receive = ({ data }) => {
        const message = JSON.parse(data);
        if (message.id !== requestId) return;
        socket.removeEventListener('message', receive);
        if (message.error) reject(new Error(message.error.message));
        else resolve(message.result);
      };
      socket.addEventListener('message', receive);
      socket.send(JSON.stringify({ id: requestId, method, params }));
    });
  }

  const expression = `JSON.stringify({
    bridge: window.__VELA_WINDOWS__?.version,
    text: document.querySelector('#root')?.innerText.trim() ?? '',
  })`;
  let page;
  do {
    const { result } = await send('Runtime.evaluate', { expression, returnByValue: true });
    page = JSON.parse(result.value);
    if (page.text) break;
    await delay(500);
  } while (Date.now() < deadline);

  assert.equal(page.bridge, 1);
  assert.ok(page.text, 'Expo failed to render the bundled page');
  const { product } = await send('Browser.getVersion');
  const { data } = await send('Page.captureScreenshot', { format: 'png' });
  await writeFile(join(output, 'vela.png'), Buffer.from(data, 'base64'));
  await writeFile(join(output, 'webview.json'), JSON.stringify({ product, url: target.url, ...page }, null, 2));
  console.log(`WebView2 ${product} rendered ${target.url}`);
} finally {
  socket.close();
  clearTimeout(watchdog);
}
