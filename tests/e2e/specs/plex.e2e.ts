import { expect } from 'e2e';
import { describe, test } from '@e2e-dev/web';
import { findPlexPgsFixture, type PlexRequest } from './plex-pgs-fixture';

function plexRequest(origin: string, token: string, clientId: string): PlexRequest {
  return async (path, method = 'GET') => {
    const url = new URL(path, origin);
    if (url.origin !== origin) throw new Error('Lab Plex fixture request left the selected server');
    const response = await fetch(url, {
      method,
      headers: { Accept: 'application/json', 'X-Plex-Token': token, 'X-Plex-Client-Identifier': clientId },
      redirect: 'error',
      signal: AbortSignal.timeout(15_000),
    }).catch(() => { throw new Error('Lab Plex fixture request could not connect'); });
    if (!response.ok) throw new Error(`Lab Plex fixture request returned HTTP ${response.status}`);
    if (method === 'PUT' || url.pathname.endsWith('/stop')) return {};
    const result = await response.json().catch(() => { throw new Error('Lab Plex returned invalid fixture metadata'); });
    return result.MediaContainer ?? result;
  };
}

describe('Plex-mode release gate', { session: 'lab-viewer' }, () => {
  test('two players share one identity and first play exposes burned-in captions', async ({ app, browser, screen }) => {
    const secretPath = '/__e2e/plex-token-22e6f332c6484e93a235';
    test.skip(!process.env.VELA_E2E_PLEX_TOKEN_FILE, 'Plex owner token is not configured');
    const { VELA_E2E_PLEX_OWNER_NAME: ownerName, VELA_E2E_PLEX_SERVER_NAME: serverName,
      VELA_E2E_PLEX_SECOND_TITLE_ID: secondTitleId } = process.env;
    if (!ownerName || !serverName || !secondTitleId) {
      throw new Error('Set VELA_E2E_PLEX_OWNER_NAME, VELA_E2E_PLEX_SERVER_NAME and VELA_E2E_PLEX_SECOND_TITLE_ID');
    }


    const plexClientIds = new Set<string>();
    let requestedBurnedSubtitles = false;
    let expectedSubtitleId: string | undefined;
    let selectingLab = false;
    let requestLab: PlexRequest | undefined;
    const transcodes = new Set<string>();
    const plexDirect = /^https:\/\/[^/]+\.plex\.direct(?::\d+)?\//;
    await browser.route(plexDirect, async route => {
      const url = new URL(route.request.url);
      if (url.pathname.startsWith('/vela/')) {
        await route.fulfill({ status: 404, body: 'not found' });
        return;
      }
      const id = route.request.headers['x-plex-client-identifier'];
      if (id) plexClientIds.add(id);
      if (selectingLab && !requestLab && id && /^\/(library|hubs)(?:\/|$)/.test(url.pathname)) {
        const token = route.request.headers['x-plex-token'] ?? url.searchParams.get('X-Plex-Token');
        if (token) requestLab = plexRequest(url.origin, token, id);
      }
      if (url.pathname.startsWith('/video/:/transcode/universal/')) {
        const session = url.searchParams.get('session');
        if (session && !url.pathname.endsWith('/stop')) transcodes.add(session);
        if (expectedSubtitleId && url.searchParams.get('subtitles') === 'burn'
          && url.searchParams.get('subtitleStreamID') === expectedSubtitleId) {
          requestedBurnedSubtitles = true;
        }
      }
      if (url.pathname === '/:/timeline') {
        await route.fulfill({ status: 200, body: '' });
        return;
      }
      await route.fallback();
    });

    const pins = /^https:\/\/plex\.tv\/api\/v2\/pins\/\d+/;
    await browser.route(pins, async route => {
      const upstream = await route.fetch();
      const value = JSON.parse(await upstream.text()) as Record<string, unknown>;
      const token = await fetch(new URL(secretPath, 'http://127.0.0.1:43251')).then(async response => {
        if (!response.ok) throw new Error('Plex test secret was unavailable');
        return response.text();
      });
      await route.fulfill({ status: upstream.status, headers: upstream.headers,
        body: JSON.stringify({ ...value, authToken: token }) });
    });

    await app.open('/vela/connect');
    await expect(screen.getByRole('heading', 'Choose a server')).toBeVisible({ timeout: 30_000 });
    await screen.getByTestId('auth-add').tap();
    await screen.getByTestId('connect-plex').tap();
    await expect(screen.getByTestId('plex-code')).toBeVisible({ timeout: 30_000 });
    const owner = screen.getByRole('button', ownerName);
    await expect(owner).toBeVisible({ timeout: 45_000 });
    await owner.tap();
    const lab = screen.getByRole('button', serverName);
    await expect(lab).toBeVisible({ timeout: 45_000 });
    selectingLab = true;
    await lab.tap();
    await expect(screen.getByRole('link', 'Home')).toBeVisible({ timeout: 45_000 });

    await expect.poll(() => !!requestLab, { timeout: 15_000 }).toBe(true);
    const request = requestLab;
    if (!request) throw new Error('Vela did not make an authenticated library request to the lab Plex');
    const seekPosition = 225;
    const captionPosition = 243;
    const fixture = await findPlexPgsFixture(request, captionPosition * 1000);
    expectedSubtitleId = fixture.subtitleId;
    const part = `/library/parts/${encodeURIComponent(fixture.partId)}`;
    const fixtureNeedsSelection = fixture.previousSubtitleId !== fixture.subtitleId;
    const selectSubtitle = (id: string) => request(`${part}?subtitleStreamID=${encodeURIComponent(id)}`, 'PUT');
    const first = browser.tabs().find(tab => tab.isActive())!;
    let second: Awaited<ReturnType<typeof browser.newTab>> | undefined;
    const closePlayer = async () => {
      const stage = screen.getByTestId('player-stage-input');
      if (await stage.isVisible()) await stage.tap();
      const close = screen.getByRole('button', 'Close player');
      if (await close.isVisible()) await close.tap();
    };
    console.log(`Plex English PGS fixture: ${fixture.title} (${fixture.titleId})`);
    try {
      if (fixtureNeedsSelection) await selectSubtitle(fixture.subtitleId);
      const query = new URLSearchParams({ versionId: fixture.versionId, positionSeconds: '0' });
      await app.open(`/vela/watch/${encodeURIComponent(fixture.titleId)}?${query}`);
      await expect(screen.getByRole('button', 'Pause')).toBeVisible({ timeout: 45_000 });

      await screen.getByTestId('player-cc-button').tap();
      const englishPgs = screen.getByRole('radio', /^(?:English, |en )PGS$/, { checked: true });
      await expect(englishPgs).toBeVisible({ timeout: 30_000 });
      await expect(englishPgs).toBeChecked();
      expect(requestedBurnedSubtitles).toBe(true);
      await expect(screen.getByRole('radio', 'Off')).toBeVisible();
      await screen.getByTestId('player-cc-button').tap();
      // Seek through the player so a server-controlled transcode can request a new stream.
      const scrubber = screen.getByTestId('player-scrub');
      await expect(scrubber).toBeEnabled({ timeout: 30_000 });
      const duration = Number(await scrubber.getAttribute('aria-valuemax'));
      expect(duration).toBeGreaterThan(captionPosition);
      const box = await scrubber.boundingBox();
      expect(box).not.toBeNull();
      await scrubber.tap({ position: { x: box!.width * seekPosition / duration, y: box!.height / 2 } });
      // Wait for playback to advance beyond the slider's optimistic seek position.
      await expect.poll(async () => Number(await scrubber.getAttribute('aria-valuenow')), { timeout: 45_000 })
        .toBeGreaterThanOrEqual(captionPosition);
      await expect(screen.getByRole('button', 'Pause')).toBeVisible();
      await app.screenshot('plex-burn-in-captions');

      second = await browser.newTab();
      await browser.goto(`/vela/watch/${encodeURIComponent(secondTitleId)}`);
      await expect(screen.getByRole('button', 'Pause')).toBeVisible({ timeout: 45_000 });
      expect(plexClientIds.size).toBe(1);
    } finally {
      if (second) {
        await closePlayer().catch(() => undefined);
        await second.close().catch(() => undefined);
      }
      await first.activate().then(closePlayer).catch(() => undefined);
      // An assertion can fail while the player is still opening. Explicitly stop any
      // transcodes the browser requested, even if it never exposed a close button.
      await Promise.allSettled([...transcodes].map(session =>
        request(`/video/:/transcode/universal/stop?session=${encodeURIComponent(session)}`)));
      if (fixtureNeedsSelection) await selectSubtitle(fixture.previousSubtitleId ?? '-1');
    }
    await browser.unroute(pins);
    await browser.unroute(plexDirect);
  });
});
