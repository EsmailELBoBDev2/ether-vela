import { createHash, sign } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { parseArgs } from 'node:util';
import app from '../../apps/vela/app.json';
import { playVersionCode } from '../../apps/vela/plugins/play-version.js';

const oauthUrl = 'https://oauth2.googleapis.com/token';
const playOrigin = 'https://androidpublisher.googleapis.com';
const applications = '/androidpublisher/v3/applications';
const githubReleases = 'https://api.github.com/repos/braedonsaunders/vela/releases/tags';

export function jwtClaims(email: string, now: number) {
  return {
    iss: email,
    scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: oauthUrl,
    iat: now,
    exp: now + 3600,
  };
}

function assertion(email: string, key: string) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(jwtClaims(email, Math.floor(Date.now() / 1000)))}`;
  return `${unsigned}.${sign('RSA-SHA256', Buffer.from(unsigned), key).toString('base64url')}`;
}

export function trackRelease(track: string, versionCode: number, releaseNotes: string) {
  const notes = Array.from(releaseNotes.trim());
  if (!notes.length) throw new Error('GitHub release notes are empty');
  const text = notes.length > 500 ? notes.slice(0, 499).join('').trimEnd() + '…' : notes.join('');
  return {
    track,
    releases: [{
      status: 'completed',
      versionCodes: [String(versionCode)],
      releaseNotes: [{ language: 'en-US', text }],
    }],
  };
}

export function testTrack(alias: string, tv: boolean, trackIds: readonly string[]) {
  if (!/^[a-z0-9][a-z0-9_-]*$/.test(alias) || ['production', 'beta'].includes(alias)) {
    throw new Error('Use internal, alpha, or an existing closed test track alias');
  }
  const aliases = alias === 'internal' ? ['internal', 'qa'] : [alias];
  const candidates = aliases.map(name => tv ? `tv:${name}` : name);
  const track = candidates.find(name => trackIds.includes(name));
  if (!track) throw new Error(`No matching testing track in Play Console (${candidates.join(' or ')})`);
  return track;
}

export function bundleRequest(edit: string, bundle: Blob) {
  return {
    path: `/upload${edit}/bundles?uploadType=media`,
    init: { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: bundle },
  };
}

export async function withPlayEdit<T>(
  { mode }: { mode: 'read' | 'validate' | 'commit' },
  work: (edit: string, play: <R = unknown>(path: string, init: RequestInit) => Promise<R>) => Promise<T>,
): Promise<T> {
  const keyPath = process.env.VELA_PLAY_SERVICE_ACCOUNT;
  if (!keyPath) throw new Error('Set VELA_PLAY_SERVICE_ACCOUNT to the service account JSON path');
  const credentials = await Bun.file(keyPath).json() as { type: string; client_email: string; private_key: string };
  if (credentials.type !== 'service_account' || !credentials.client_email || !credentials.private_key) {
    throw new Error('Expected a Google service account JSON key');
  }
  const oauth = await fetch(oauthUrl, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: assertion(credentials.client_email, credentials.private_key),
    }),
  });
  if (!oauth.ok) throw new Error(`Google OAuth exchange: HTTP ${oauth.status}`);
  const { access_token } = await oauth.json() as { access_token: string };

  async function play<T = unknown>(path: string, init: RequestInit): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${access_token}`);
    const response = await fetch(playOrigin + path, {
      ...init, headers, signal: AbortSignal.timeout(10 * 60 * 1000),
    });
    if (!response.ok) {
      const failure = await response.json().catch(() => null) as { error?: { message?: string } } | null;
      throw new Error(`${init.method} ${path}: HTTP ${response.status} ${failure?.error?.message ?? ''}`);
    }
    return (init.method === 'DELETE' || response.status === 204 ? undefined : await response.json()) as T;
  }

  const edits = `${applications}/${app.expo.android.package}/edits`;
  const { id } = await play<{ id: string }>(edits, { method: 'POST' });
  const edit = `${edits}/${encodeURIComponent(id)}`;
  let committed = false;
  try {
    const result = await work(edit, play);
    if (mode !== 'read') await play(`${edit}:validate`, { method: 'POST' });
    if (mode === 'commit') {
      await play(`${edit}:commit`, { method: 'POST' });
      committed = true;
    }
    return result;
  } finally {
    if (!committed) {
      await play(edit, { method: 'DELETE' }).catch(error => {
        console.error(`Could not discard Play edit ${id}: ${error.message}`);
        process.exitCode = 1;
      });
    }
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      phone: { type: 'string' },
      tv: { type: 'string' },
      track: { type: 'string', default: 'internal' },
      'tv-track': { type: 'string' },
      'dry-run': { type: 'boolean' },
      'list-tracks': { type: 'boolean' },
    },
  });
  if (!values['list-tracks'] && (!values.phone || !values.tv)) {
    throw new Error('Pass --phone and --tv with the AAB paths');
  }

  await withPlayEdit({
    mode: values['list-tracks'] ? 'read' : values['dry-run'] ? 'validate' : 'commit',
  }, async (edit, play) => {
    const { tracks: available = [] } = await play<{ tracks?: { track: string }[] }>(
      `${edit}/tracks`, { method: 'GET' },
    );
    const trackIds = available.map(({ track }) => track).sort();
    console.log(`Play tracks: ${trackIds.join(', ') || '(none)'}`);
    if (values['list-tracks']) return;

    const bundlePaths = [values.phone!, values.tv!];
    const bundles = bundlePaths.map(path => Bun.file(path));
    if (bundlePaths[0] === bundlePaths[1] || bundles.some(bundle => !bundle.size)) {
      throw new Error('Pass two distinct, non-empty AABs');
    }
    const tracks = [
      testTrack(values.track, false, trackIds),
      testTrack(values['tv-track'] ?? values.track, true, trackIds),
    ];

    const codes = [false, true].map(tv => playVersionCode(app.expo.android.versionCode, tv));
    const tag = `v${app.expo.version}`;
    const release = await fetch(`${githubReleases}/${encodeURIComponent(tag)}`, {
      headers: process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {},
    });
    if (!release.ok) throw new Error(`GitHub release ${tag}: HTTP ${release.status}`);
    const { body } = await release.json() as { body: string | null };
    const updates = tracks.map((track, index) => trackRelease(track, codes[index], body ?? ''));

    const { bundles: existing = [] } = await play<{ bundles?: { versionCode: number; sha256: string }[] }>(
      `${edit}/bundles`, { method: 'GET' },
    );
    for (const [index, bundle] of bundles.entries()) {
      const prior = existing.find(item => item.versionCode === codes[index]);
      if (prior) {
        const digest = createHash('sha256');
        for await (const chunk of createReadStream(bundlePaths[index])) digest.update(chunk);
        if (digest.digest('hex') !== prior.sha256?.toLowerCase()) {
          throw new Error(`Play already has different bytes for versionCode ${codes[index]}`);
        }
        continue;
      }
      const { path, init } = bundleRequest(edit, bundle);
      const { versionCode } = await play<{ versionCode: number }>(path, init);
      if (versionCode !== codes[index]) {
        throw new Error(`Bundle for ${tracks[index]} has versionCode ${versionCode}, expected ${codes[index]}`);
      }
    }
    for (const update of updates) {
      await play(`${edit}/tracks/${encodeURIComponent(update.track)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(update),
      });
    }
    return { tag, tracks };
  }).then(result => {
    if (result) {
      const { tag, tracks } = result;
      console.log(`${values['dry-run'] ? 'Validated without committing' : 'Committed'} ${tag} on ${tracks.join(' and ')}`);
    }
  });
}

if (import.meta.main) {
  await main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
