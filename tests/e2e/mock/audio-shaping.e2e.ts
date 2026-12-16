import { test } from '@e2e-dev/web';
import { expect } from 'e2e';
import type { PlaybackPlan, PlaybackRequest, PlayerObservation } from '@vela/protocol/types';
import { runningBrowserPage } from '../muted-browser';
import { waitForVideoPlayback, videoState } from './player-ready';
import { signInMockViewer } from './sign-in';

for (const measured of [true, false]) {
  test(`Audio shaping stays on the same direct play with ${measured ? 'a measured track' : 'a local loudness meter'}`, async ({ app, browser, screen }) => {
    await app.open('/vela/');
    const origin = new URL(await browser.url()).origin;
    const fixture = new URL('/__admin/audio-shaping', origin);
    const watch = new URL('/__admin/download-watch/title-1-1', origin);
    const savedFixture = await (await fetch(fixture)).json();
    const savedWatch = await (await fetch(watch)).json();
    const setFixture = (value: { enabled: boolean; measured?: boolean }) => fetch(fixture, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
    });
    expect((await setFixture({ enabled: true, measured })).status).toBe(200);
    let page: ReturnType<typeof runningBrowserPage> | undefined;
    const starts: PlaybackRequest[] = [];
    const observations: { path: string; report: PlayerObservation }[] = [];
    const record = (request: { method(): string; url(): string; postDataJSON(): unknown }) => {
      if (request.method() !== 'POST') return;
      const path = new URL(request.url()).pathname;
      if (path === '/vela/v0/playback') starts.push(request.postDataJSON() as PlaybackRequest);
      if (/\/sessions\/[^/]+\/observations$/.test(path)) observations.push({ path, report: request.postDataJSON() as PlayerObservation });
    };
    try {
      await signInMockViewer(app, screen);
      page = runningBrowserPage(origin);
      page.on('request', record);
      await page.setViewportSize({ width: 1440, height: 900 });
      if (!measured) {
        await page.addInitScript(() => {
          const Original = globalThis.AudioWorkletNode;
          if (!Original) return;
          globalThis.AudioWorkletNode = class extends Original {
            constructor(context: BaseAudioContext, name: string, options?: AudioWorkletNodeOptions) {
              super(context, name, options);
              if (name === 'vela-programme-loudness') Reflect.set(globalThis, '__velaProgrammeMeter', true);
            }
          };
        });
      }
      const started = page.waitForResponse(response => new URL(response.url()).pathname === '/vela/v0/playback' && response.ok());
      await app.open('/vela/watch/title-1-1?positionSeconds=30');
      const plan: PlaybackPlan = await (await started).json();
      await waitForVideoPlayback(browser, screen);
      expect(plan.selectedPathId).toBe('direct');
      expect(plan.loudness?.lufs).toBe(measured ? -30 : undefined);
      expect(starts[0]?.client.features?.audioShaping).toEqual({ nightMode: true, dialogueBoost: true, loudness: true });
      expect(starts[0]?.audioShaping).toBeUndefined();

      await page.mouse.move(100, 120);
      await page.getByTestId('player-audio-button').click();
      const night = screen.getByTestId('player-audio-shaping-nightMode');
      const dialogue = screen.getByTestId('player-audio-shaping-dialogueBoost');
      const loudness = screen.getByTestId('player-audio-shaping-loudness');
      await expect(night).toHaveAttribute('aria-label', 'Night mode, Off');
      await expect(dialogue).toHaveAttribute('aria-label', 'Dialogue boost, Low');
      await expect(loudness).toHaveAttribute('aria-label', 'Loudness levelling, On');
      if (!measured) {
        await expect.poll(() => page!.evaluate(() => Reflect.get(globalThis, '__velaProgrammeMeter') === true)).toBe(true);
      }
      const position = (await videoState(browser)).position;
      await night.press('Enter');
      await dialogue.press('Enter');
      await loudness.press('Enter');
      await expect(night).toHaveAttribute('aria-label', 'Night mode, On');
      await expect(dialogue).toHaveAttribute('aria-label', 'Dialogue boost, High');
      await expect(loudness).toHaveAttribute('aria-label', 'Loudness levelling, Off');
      await expect.poll(() => observations.some(({ path, report }) =>
        path.endsWith(`/${plan.sessionId}/observations`) &&
        report.audioShaping?.appliedBy === 'client' && report.audioShaping.nightMode &&
        report.audioShaping.dialogueBoost === 'high' && !report.audioShaping.loudness &&
        report.selectedPathId === 'direct' && report.sourceGeneration === plan.sourceGeneration)).toBe(true);
      await expect.poll(async () => (await videoState(browser)).position > position).toBe(true);
      expect(starts).toHaveLength(1);
      const samePlay = observations.filter(entry => entry.path.endsWith(`/${plan.sessionId}/observations`));
      expect(samePlay.every(({ report }) => report.seekGeneration === plan.seekGeneration)).toBe(true);
    } finally {
      page?.off('request', record);
      await app.open('/vela/');
      expect((await setFixture(savedFixture)).status).toBe(200);
      expect((await fetch(watch, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(savedWatch),
      })).status).toBe(200);
    }
  });
}

test('a server-only shaping change restarts at the paused playhead', async ({ app, browser, screen }) => {
  await app.open('/vela/');
  const origin = new URL(await browser.url()).origin;
  const fixture = new URL('/__admin/audio-shaping', origin);
  const watch = new URL('/__admin/download-watch/title-1-1', origin);
  const savedFixture = await (await fetch(fixture)).json();
  const savedWatch = await (await fetch(watch)).json();
  const setFixture = (value: { enabled: boolean }) => fetch(fixture, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
  });
  expect((await setFixture({ enabled: true })).status).toBe(200);
  try {
    await signInMockViewer(app, screen);
    const page = runningBrowserPage(origin);
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript(() => { Object.defineProperty(globalThis, 'AudioContext', { value: undefined }); });
    const start = () => page.waitForResponse(response =>
      new URL(response.url()).pathname === '/vela/v0/playback' && response.request().method() === 'POST');
    const first = start();
    await app.open('/vela/watch/title-1-1?positionSeconds=30');
    const started = await first;
    expect(started.status()).toBe(200);
    const initial: PlaybackPlan = await started.json();
    expect(initial.selectedPathId).toBe('transcode');
    await waitForVideoPlayback(browser, screen);
    await page.mouse.move(100, 120);
    await page.getByTestId('player-toggle').click();
    await expect(screen.getByTestId('player-toggle')).toHaveAttribute('aria-label', 'Play');
    const position = (await videoState(browser)).position;
    await page.getByTestId('player-audio-button').click();
    const second = start();
    await screen.getByTestId('player-audio-shaping-nightMode').press('Enter');
    const replacement = await second;
    expect(replacement.status()).toBe(200);
    const request = replacement.request().postDataJSON() as PlaybackRequest;
    const plan: PlaybackPlan = await replacement.json();
    expect(request.client.features?.audioShaping).toBeUndefined();
    expect(request.audioShaping).toEqual({ nightMode: true, dialogueBoost: 'low', loudness: true });
    expect(request.versionId).toBe(initial.selectedVersionId);
    expect(request.audioTrackId).toBe(initial.selectedAudioTrackId);
    expect(Math.abs((request.positionSeconds ?? 0) - position)).toBeLessThan(1);
    expect(plan.sessionId).not.toBe(initial.sessionId);
    expect(plan.audioShaping).toEqual({ nightMode: true, dialogueBoost: 'low', loudness: true, appliedBy: 'server' });
    await expect.poll(async () => {
      const video = await videoState(browser);
      return video.hasFrame && video.paused && Math.abs(video.position - position) < 1;
    }).toBe(true);
  } finally {
    await app.open('/vela/');
    expect((await setFixture(savedFixture)).status).toBe(200);
    expect((await fetch(watch, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(savedWatch),
    })).status).toBe(200);
  }
});
