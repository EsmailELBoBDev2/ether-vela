import { serverAddress, type ServerKind } from '../session/servers';
import { plexHeaders, type PlexDevice } from './plex/auth';
import { fetchBounded, readJsonBody, timeoutSignal } from '../protocol/timeout';

/** What an address answers before any credential is sent. */
export interface Probe {
  /** insecure: a secure page cannot read a plain-HTTP server (mixed content), so it was not asked. */
  state: 'found' | 'invalid' | 'unreachable' | 'unsupported' | 'insecure';
  kind: ServerKind | '';
  name: string;
  version: string;
  machineIdentifier?: string;
  /** The address a record would keep: origin plus base path, no user-info, query or fragment. */
  url: string;
}

const PROBE_MS = 6000;
const PUBLIC_JSON = { Accept: 'application/json' };
const publicRead = { redirect: 'error', credentials: 'same-origin' } as const;

/** Public reads with redirects refused, so an address is identified only by what it serves itself. No Vela or server
 * credential is sent; only a same-origin auth proxy's own cookie, which it needs to admit the request at all. */
async function read(url: string, headers: Record<string, string>): Promise<Record<string, unknown> | undefined> {
  try {
    return await fetchBounded(url, { ...publicRead, headers }, async (response, onCancel) =>
      response.ok ? object(await readJsonBody(response, onCancel)) : undefined, PROBE_MS);
  } catch { return undefined; }
}
const text = (value: unknown, max = 100) => typeof value === 'string' ? value.trim().slice(0, max) : '';
const object = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
  ? value as Record<string, unknown> : undefined;

/** Which candidate addresses to try: an address without a scheme is tried over HTTPS first. */
function candidates(input: string): string[] {
  const value = input.trim();
  if (!value || value.length > 2048) return [];
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? [value] : [`https://${value}`, `http://${value}`];
}

/**
 * Identify a server by its public endpoints: Jellyfin and Emby `System/Info/Public`, Plex `/identity`,
 * Vela `/vela/v0/capabilities`. Every read is bounded; nothing here carries a credential. Ether also
 * answers in other servers' protocols, so its own endpoint decides first. It is offered (`found`)
 * only where Ether servers can be added (a standalone app); elsewhere it is `unsupported`.
 */
export async function probeServer(input: string, device: PlexDevice, pageSecure: boolean, ether = false): Promise<Probe> {
  const tried = candidates(input);
  let parsed = false, blocked = '', answered = '';
  for (const candidate of tried) {
    let address: { origin: string; basePath: string };
    try { address = serverAddress(candidate, 'jellyfin'); } catch { continue; }
    parsed = true;
    // The browser refuses plain HTTP from an HTTPS page; say so instead of reporting silence.
    if (pageSecure && address.origin.startsWith('http:')) { blocked ||= address.origin + (address.basePath === '/' ? '' : address.basePath); continue; }
    const base = address.origin + (address.basePath === '/' ? '' : address.basePath);
    const [jellyfin, plex, vela, silo] = await Promise.all([
      read(`${base}/System/Info/Public`, PUBLIC_JSON),
      address.basePath === '/' ? read(`${address.origin}/identity`, plexHeaders(device)) : Promise.resolve(undefined),
      read(`${address.origin}/vela/v0/capabilities`, PUBLIC_JSON),
      nativeSilo(base),
    ]);
    const server = object(vela?.server);
    if (server && vela?.protocolVersion === 0) return { state: ether ? 'found' : 'unsupported', kind: 'ether', name: text(server.name), version: text(server.version, 40), url: address.origin };
    if (silo) return silo;
    if (jellyfin && text(jellyfin.Id) && text(jellyfin.Version)) {
      const native = await siloFromCompat(base, jellyfin);
      if (native) return native;
      // Jellyfin names itself; Emby's public info carries no Jellyfin product name.
      const kind: ServerKind = /jellyfin/i.test(text(jellyfin.ProductName)) ? 'jellyfin' : 'emby';
      return { state: 'found', kind, name: text(jellyfin.ServerName), version: text(jellyfin.Version, 40), url: base };
    }
    const identity = plex?.MediaContainer as Record<string, unknown> | undefined;
    const machine = plexMachine(identity?.machineIdentifier);
    if (machine) return { state: 'found', kind: 'plex', name: '', version: text(identity?.version, 40), url: address.origin, machineIdentifier: machine };
    // Any readable answer (even an error page) means the address is reachable but not a media server. An address
    // typed without a scheme can still be one over plain HTTP, so that is asked before saying so.
    if (!answered && await fetch(base, { method: 'HEAD', redirect: 'manual', credentials: 'same-origin', signal: timeoutSignal(PROBE_MS) }).then(() => true, () => false)) answered = base;
  }
  if (answered) return { state: 'unsupported', kind: '', name: '', version: '', url: answered };
  if (blocked) return { state: 'insecure', kind: '', name: '', version: '', url: blocked };
  return { state: parsed ? 'unreachable' : 'invalid', kind: '', name: '', version: '', url: '' };
}

/** Identify a saved address without sending any Plex credentials. */
export async function probePlexMachine(origin: string, device: PlexDevice, secure: boolean): Promise<string | undefined> {
  if (secure && origin.startsWith('http:')) return undefined;
  const body = await read(`${origin}/identity`, plexHeaders(device));
  return plexMachine((body?.MediaContainer as { machineIdentifier?: unknown } | undefined)?.machineIdentifier);
}

function plexMachine(machine: unknown): string | undefined {
  return typeof machine === 'string' && machine.length > 0 && machine.length <= 128 && !/\s/.test(machine) ? machine : undefined;
}

/** Detect a Vela endpoint without sending this server's credentials. */
export async function probeEther(origin: string, timeoutMs = 3000): Promise<{ origin: string; id: string; name: string; plexAccountSignIn: boolean } | null> {
  try {
    const url = new URL(origin);
    if (!['http:', 'https:'].includes(url.protocol)) return null;
    return await fetchBounded(`${url.origin}/vela/v0/capabilities`, { ...publicRead, headers: PUBLIC_JSON }, async (response, onCancel) => {
      if (response.status !== 200 || !/^application\/json(?:\s*;|\s*$)/i.test(response.headers.get('content-type') ?? '')) return null;
      const value = object(await readJsonBody(response, onCancel));
      const server = object(value?.server);
      if (value?.protocolVersion !== 0 || !server || typeof server.id !== 'string' || !server.id.trim()
        || typeof server.name !== 'string' || !server.name.trim() || !object(value.features)) return null;
      return { origin: url.origin, id: server.id, name: server.name, plexAccountSignIn: value.plexAccountSignIn === true };
    }, timeoutMs);
  } catch { return null; }
}

async function nativeSilo(base: string): Promise<Probe | undefined> {
  const headers = { Accept: 'application/json' };
  const [identity, info] = await Promise.all([
    read(`${base}/api/v2/system/identity`, headers),
    read(`${base}/api/v2/system/info`, headers),
  ]);
  const links = info?.links as { identity?: unknown; openapi?: unknown } | undefined;
  if (!text(identity?.server_id) || info?.api_major !== 2 || links?.identity !== '/api/v2/system/identity'
    || links?.openapi !== '/api/v2/openapi.json' || (info.request_origin && info.request_origin !== new URL(base).origin)) return;
  const branding = await read(`${base}/api/v2/theme/branding`, headers);
  return { state: 'found', kind: 'silo', name: text(branding?.server_name) || 'Silo', version: text(info.server_version, 40), url: base };
}

async function siloFromCompat(base: string, publicInfo: Record<string, unknown>): Promise<Probe | undefined> {
  const candidate = new URL(base);
  // The compatibility identity is intentionally Jellyfin-shaped. Only use Silo's
  // default local port pair with its default compatibility name as a discovery hint.
  if (candidate.port !== '8096' || text(publicInfo.ServerName) !== 'Silo') return;
  candidate.port = '8090';
  return nativeSilo(candidate.href.replace(/\/$/, ''));
}

/** Re-probe a saved compatibility address without sending its stored credentials. */
export async function probeSavedSilo(base: string, secure: boolean): Promise<Probe | undefined> {
  if (secure && base.startsWith('http:')) return;
  const direct = await nativeSilo(base);
  if (direct || new URL(base).port !== '8096') return direct;
  const info = await read(`${base}/System/Info/Public`, { Accept: 'application/json' });
  return info && siloFromCompat(base, info);
}
