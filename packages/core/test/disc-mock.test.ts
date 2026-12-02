import { afterAll, beforeAll, expect, test } from 'bun:test';
import { launchMock, type RunningMock } from '../../../mock-server/test/launch';
import { createVela } from '../src/store';
import { MemoryStore } from './helpers';

let mock: RunningMock;
beforeAll(async () => { mock = await launchMock({ VELA_MOCK_DISC_MENUS: '1' }); });
afterAll(async () => { await mock?.stop(); });

function client() {
  return createVela({
    etherOrigin: mock.url, mock: true, secrets: new MemoryStore(), device: { name: 'Disc test', platform: 'web' },
    appVersion: '0.2.0', artWidth: 960, rendererVersion: 20,
    media: { containers: ['mp4'], videoCodecs: ['h264'], audioCodecs: [], subtitleFormats: [], hls: true, mse: true, hdr: [] },
  });
}

test('the Vela store opens a mock disc and revokes its media grant on sign-out', async () => {
  const app = client();
  await app.disc.open('disc-dvd', { start: 'topMenu', viewport: { width: 960, height: 540 }, pointer: true });
  try {
    const { status, session, focus } = app.getState().disc;
    expect({ status, error: app.getState().disc.error }).toEqual({ status: 'active', error: undefined });
    expect(focus).toBe('play');
    if (session?.state.mode !== 'scene') throw new Error('Missing scene');
    const atlas = session.state.scene.buttons[0]!.selected!.atlas;
    expect(new URL(atlas).origin).toBe(mock.url);
    expect((await fetch(atlas)).ok).toBe(true);
    await app.disc.key('down');
    expect(app.getState().disc.focus).toBe('chapters');
    await app.disc.key('ok');
    expect(app.getState().disc.session?.state).toMatchObject({ mode: 'scene', scene: { id: 'dvd-chapters' } });
    await app.auth.signOut();
    expect(app.getState().disc.status).toBe('idle');
    expect((await fetch(atlas)).status).toBe(401);
  } finally {
    await app.disc.close();
  }
});

test('a queued end-of-playback event follows its feature across popup dismissal', async () => {
  const app = client();
  try {
    await app.disc.open('disc-hdmv', { start: 'topMenu' });
    await app.disc.activate('play');
    await app.disc.key('popupMenu');
    expect(app.getState().disc.session?.state).toMatchObject({ mode: 'scene', scene: { overlay: true } });
    await Promise.all([app.disc.key('back'), app.disc.playback('ended', 8)]);
    expect(app.getState().disc.session?.state).toMatchObject({ mode: 'scene', scene: { id: 'hdmv-top', overlay: false } });
  } finally { await app.disc.close(); }
});

test('the feature finishing during an authored Top menu transition leaves the menu available', async () => {
  const app = client();
  try {
    await app.disc.open('disc-hdmv', { start: 'topMenu' });
    await app.disc.activate('play');
    const feature = app.getState().disc.session?.state;
    if (feature?.mode !== 'play') throw new Error('Missing feature');
    const menu = app.disc.key('topMenu');
    app.disc.featureFailed(feature.plan.sessionId);
    await menu;
    expect(app.getState().disc).toMatchObject({
      status: 'active', session: { state: { mode: 'scene', scene: { id: 'hdmv-top' } } },
    });
  } finally { await app.disc.close(); }
});
