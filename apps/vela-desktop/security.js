'use strict';

const SCHEME = 'vela-app';
const APP_ORIGIN = `${SCHEME}://app`;
const START = `${APP_ORIGIN}/vela/`;
const CSP = [
  "default-src 'none'",
  "script-src 'self' 'wasm-unsafe-eval'",
  "style-src 'self' 'unsafe-inline'",
  "worker-src 'self' blob:",
  "img-src 'self' data: blob: http: https:",
  "font-src 'self' data: blob:",
  "media-src 'self' blob: http: https:",
  "connect-src 'self' blob: http: https:",
  "frame-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

function appDocument(address) {
  try {
    const url = new URL(address);
    return url.protocol === `${SCHEME}:` && url.host === 'app' && !url.username && !url.password
      && (url.pathname === '/vela' || url.pathname.startsWith('/vela/'));
  } catch { return false; }
}

function attachNavigation(contents, openExternal) {
  const guard = event => { if (!appDocument(event.url)) event.preventDefault(); };
  for (const event of ['will-navigate', 'will-frame-navigate', 'will-redirect']) contents.on(event, guard);
  contents.setWindowOpenHandler(({ url }) => {
    // The desktop PIN flow and the app's external links open in the system browser.
    if (!appDocument(url)) openExternal(url);
    return { action: 'deny' };
  });
}

function developmentEnv(app, env = process.env) {
  return app.isPackaged ? {} : env;
}

module.exports = { SCHEME, APP_ORIGIN, START, CSP, appDocument, attachNavigation, developmentEnv };
