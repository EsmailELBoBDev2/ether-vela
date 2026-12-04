'use strict';

const { APP_ORIGIN } = require('./security');
const methods = new Set(['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']);
const discoveryPaths = /\/(?:System\/Info\/Public|api\/v2\/(?:system\/(?:identity|info)|theme\/branding))$/i;
const discoveryHeaders = new Set(['accept', 'x-plex-product', 'x-plex-version', 'x-plex-client-identifier',
  'x-plex-platform', 'x-plex-device', 'x-plex-device-name']);
const publicHeaders = new Set(['accept', 'accept-language', 'cache-control', 'pragma', 'range']);
const passiveDestinations = new Set(['audio', 'font', 'image', 'video']);
const redirectCodes = new Set([301, 302, 303, 307, 308]);

function httpURL(value) {
  try {
    const url = new URL(value);
    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password) return url;
  } catch {}
  return null;
}

function serverRequests(fetch) {
  let saved = new Set(), exchange;
  function setRegistry(raw) {
    const next = new Set();
    for (const record of JSON.parse(raw || '{}').servers ?? []) {
      const origin = httpURL(record?.origin);
      if (origin && origin.origin === record.origin) next.add(origin.origin);
    }
    saved = next;
  }
  function permitExchange(value) {
    const url = httpURL(value);
    if (!url || url.origin !== value) throw new Error('Invalid server origin');
    exchange = { origin: url.origin, expires: Date.now() + 20_000 };
  }
  function scope(url, method, headers) {
    if (saved.has(url.origin)
      || (url.origin === 'https://plex.tv' && url.pathname.startsWith('/api/v2/'))
      || (url.origin === 'https://discover.provider.plex.tv' && method === 'GET')) return 'server';
    if (method === 'POST' && url.pathname === '/vela/v0/auth/plex' && !url.search &&
        exchange?.origin === url.origin && exchange.expires > Date.now()) return 'exchange';
    if (!url.search && (method === 'HEAD' || (method === 'GET' && (url.pathname === '/identity'
      || url.pathname === '/vela/v0/capabilities' || discoveryPaths.test(url.pathname))))
      && headers.every(header => discoveryHeaders.has(header))) return 'discovery';
    return undefined;
  }

  async function respond(request) {
    const url = httpURL(request.url);
    // Electron supplies this from Chromium's request initiator, independently of HTTP headers.
    if (!url || request.initiatorOrigin !== APP_ORIGIN) return Response.error();
    const preflight = request.method === 'OPTIONS' && request.headers.has('access-control-request-method');
    const method = preflight ? request.headers.get('access-control-request-method') : request.method;
    const requested = preflight
      ? (request.headers.get('access-control-request-headers') || '').split(',').map(header => header.trim().toLowerCase()).filter(Boolean)
      : [...request.headers.keys()].filter(header => !/^(?:user-agent|origin|referer|sec-|accept-(?:language|encoding)$)/.test(header));
    const grant = methods.has(method) && scope(url, method, requested);
    // Intercepted HTTP requests bypass Chromium's CORS loader. For destinations outside
    // a Vela grant, send only public reads and require the server's own CORS opt-in,
    // except for opaque, passive resource loads that Chromium cannot expose to script.
    const passive = request.headers.get('sec-fetch-mode') === 'no-cors'
      && passiveDestinations.has(request.headers.get('sec-fetch-dest'));
    if (!grant && (preflight || !['GET', 'HEAD'].includes(method) || !requested.every(name => publicHeaders.has(name)))) {
      return Response.error();
    }

    const cors = new Headers({
      'Access-Control-Allow-Origin': APP_ORIGIN,
      'Access-Control-Allow-Methods': method,
      'Access-Control-Expose-Headers': '*',
      Vary: 'Origin, Access-Control-Request-Method, Access-Control-Request-Headers',
    });
    if (preflight) {
      if (requested.length) cors.set('Access-Control-Allow-Headers', requested.join(', '));
      return new Response(null, { status: 204, headers: cors });
    }

    if (grant === 'exchange') exchange = undefined;
    const headers = new Headers(request.headers);
    for (const header of ['cookie', 'host', 'origin', 'referer', 'content-length']) headers.delete(header);
    if (!grant && !passive) headers.set('origin', APP_ORIGIN);
    const response = await fetch(url.href, {
      method, headers, body: request.body, duplex: 'half', signal: request.signal,
      credentials: 'omit', redirect: 'manual', bypassCustomProtocolHandlers: true,
    }).catch(() => Response.error());
    if (response.type === 'error') return response;
    const allowed = response.headers.get('access-control-allow-origin');
    if (!grant && !passive && allowed !== APP_ORIGIN && allowed !== '*') {
      await response.body?.cancel();
      return Response.error();
    }
    // Chromium follows in-scope redirects, retaining the true response URL for relative HLS paths.
    if (redirectCodes.has(response.status)) {
      const location = response.headers.get('location');
      let target;
      try { target = location && httpURL(new URL(location, url).href); } catch {}
      if (!target || (grant && (target.origin !== url.origin || scope(target, method, requested) !== grant))) {
        await response.body?.cancel();
        return Response.error();
      }
    }
    const outgoing = new Headers(response.headers);
    outgoing.delete('set-cookie');
    outgoing.delete('set-cookie2');
    outgoing.delete('access-control-allow-credentials');
    if (outgoing.has('content-encoding')) {
      outgoing.delete('content-encoding');
      outgoing.delete('content-length');
    }
    if (grant) for (const [name, value] of cors) outgoing.set(name, value);
    outgoing.set('cache-control', 'no-store');
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: outgoing });
  }

  return { setRegistry, permitExchange, respond };
}

module.exports = { serverRequests };
