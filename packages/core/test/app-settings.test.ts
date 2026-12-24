import { expect, test } from 'bun:test';
import { appSettingsFrom, appSettingsParts, AppSettingsSync, serverAppSettings, type AppSettings, type AppSettingsSyncHost, type AppSettingsSyncState, type ServerAppSettings } from '../src/app-settings';
import { DEFAULT_SIDE_CLIP } from '../src/side-clip';
import { storedPlayerSettings } from '../src/store/player-settings';

const defaults = (): AppSettings => {
  const { player, clip } = appSettingsParts({});
  return appSettingsFrom(player, { ...clip, link: '' });
};

/** A device and a server, with a timer the test fires by hand. */
function harness(server: { settings: AppSettings; stored: boolean; kid?: boolean } | null | 'unreachable', device: AppSettings, state: AppSettingsSyncState = { uploaded: false, dirty: false }) {
  let local = structuredClone(device);
  let saved = state;
  const saves: AppSettings[] = [];
  const timers: (() => void)[] = [];
  let reachable = server !== 'unreachable';
  let remote = server === 'unreachable' ? null : server;
  const reply = (): ServerAppSettings | null => remote ? { settings: structuredClone(remote.settings), stored: remote.stored, kid: remote.kid === true } : null;
  const host: AppSettingsSyncHost = {
    fetch: async () => {
      if (!reachable) throw new Error('offline');
      return reply();
    },
    save: async settings => {
      if (!reachable) throw new Error('offline');
      if (!remote) return null;
      saves.push(structuredClone(settings));
      remote = { ...remote, stored: true, settings: { ...structuredClone(settings), brainRot: { ...settings.brainRot, show: remote.kid ? 'off' : settings.brainRot.show } } };
      return reply();
    },
    local: () => structuredClone(local),
    apply: settings => { local = structuredClone(settings); },
    readState: () => saved,
    writeState: next => { saved = next; },
    setTimer: run => { timers.push(run); return timers.length; },
    clearTimer: () => { timers.length = 0; },
  };
  return {
    host,
    get local() { return local; },
    set local(next: AppSettings) { local = next; },
    get state() { return saved; },
    get remote() { return remote; },
    saves,
    reachable: (on: boolean) => { reachable = on; },
    async fire() {
      const run = timers.shift();
      run?.();
      await new Promise(resolve => setTimeout(resolve, 0));
    },
    timers,
  };
}

test('the device and server documents map both ways', () => {
  const player = storedPlayerSettings({ streaming: { wifi: '1080p', mobile: '360p' }, autoplayNext: false, stillWatchingAfter: 5, skipIntro: 'automatic', skipCredits: 'off', episodeSpoilers: { hideEpisodeNames: true } });
  const clip = { ...DEFAULT_SIDE_CLIP, mode: 'split' as const, side: 'top' as const, link: 'https://youtu.be/i0M4ARe9v0Y' };
  const doc = appSettingsFrom(player, clip);
  expect(doc).toMatchObject({ streamingQualityWifi: '1080p', streamingQualityMobile: '360p', autoplayNext: false, stillWatching: 5, skipIntro: 'automatic', skipCredits: 'off', skipRecap: 'button' });
  expect(doc.hideSpoilers).toEqual({ stills: false, summaries: false, names: true });
  expect(doc.brainRot).toEqual({ show: 'split', corner: 'bottom-right', side: 'top', size: 'medium', quality: 'auto', delay: 0, url: 'https://youtu.be/i0M4ARe9v0Y' });
  const back = appSettingsParts(JSON.parse(JSON.stringify(doc)));
  expect(appSettingsFrom(back.player, back.clip)).toEqual(doc);
});

test('a server reply is read defensively', () => {
  expect(serverAppSettings(null)).toBeNull();
  expect(serverAppSettings({ stored: true })).toBeNull();
  const reply = serverAppSettings({ settings: { skipIntro: 'sometimes', stillWatching: 4, streamingQualityWifi: '720p', brainRot: { show: 'pip' } }, stored: true, kid: 'yes' });
  expect(reply?.stored).toBe(true);
  expect(reply?.kid).toBe(false);
  expect(reply?.settings).toMatchObject({ skipIntro: 'button', stillWatching: 3, streamingQualityWifi: '720p' });
  expect(reply?.settings.brainRot.show).toBe('off');
});

test('the server copy wins over the device', async () => {
  const device = { ...defaults(), autoplayNext: false };
  const server = { ...defaults(), skipIntro: 'automatic' as const, streamingQualityMobile: '480p' as const };
  const h = harness({ settings: server, stored: true }, device);
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  expect(sync.mode).toBe('server');
  expect(h.local).toEqual(server);
  expect(h.saves).toHaveLength(0);
  expect(h.state).toEqual({ uploaded: true, dirty: false });
});

test('the first sign-in uploads the device choices once', async () => {
  const device = { ...defaults(), skipCredits: 'off' as const, brainRot: { ...defaults().brainRot, show: 'corner' as const } };
  const h = harness({ settings: defaults(), stored: false }, device);
  await new AppSettingsSync(h.host).start();
  expect(h.saves).toEqual([device]);
  expect(h.local).toEqual(device);
  expect(h.state).toEqual({ uploaded: true, dirty: false });

  // The owner clears the server's copy later: this device has uploaded once already, so it takes
  // the server's defaults rather than sending its own again.
  const again = harness({ settings: defaults(), stored: false }, device, h.state);
  await new AppSettingsSync(again.host).start();
  expect(again.saves).toHaveLength(0);
  expect(again.local).toEqual(defaults());
});

test('a server without app settings leaves the choices on this device', async () => {
  const device = { ...defaults(), autoplayNext: false };
  const h = harness(null, device);
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  expect(sync.mode).toBe('device');
  h.local = { ...device, skipRecap: 'off' };
  sync.changed();
  expect(h.timers).toHaveLength(0);
  expect(h.local).toEqual({ ...device, skipRecap: 'off' });
  expect(h.state).toEqual({ uploaded: false, dirty: false });
});

test('changes are saved after a pause, once', async () => {
  const h = harness({ settings: defaults(), stored: true }, defaults(), { uploaded: true, dirty: false });
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  h.local = { ...h.local, brainRot: { ...h.local.brainRot, url: 'https://youtu.be/i0M4' } };
  sync.changed();
  h.local = { ...h.local, brainRot: { ...h.local.brainRot, url: 'https://youtu.be/i0M4ARe9v0Y' } };
  sync.changed();
  expect(h.state.dirty).toBe(true);
  expect(h.timers).toHaveLength(1);
  await h.fire();
  expect(h.saves).toHaveLength(1);
  expect(h.saves[0]?.brainRot.url).toBe('https://youtu.be/i0M4ARe9v0Y');
  expect(h.state).toEqual({ uploaded: true, dirty: false });
  // Nothing changed: nothing to send.
  sync.changed();
  expect(h.timers).toHaveLength(0);
});

test('changes made offline are sent at the next start', async () => {
  const h = harness('unreachable', defaults(), { uploaded: true, dirty: false });
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  expect(sync.mode).toBe('offline');
  h.local = { ...h.local, autoplayNext: false };
  sync.changed();
  expect(h.timers).toHaveLength(0);
  expect(h.state.dirty).toBe(true);

  const later = harness({ settings: { ...defaults(), skipIntro: 'off' }, stored: true }, h.local, h.state);
  await new AppSettingsSync(later.host).start();
  expect(later.saves).toEqual([{ ...defaults(), autoplayNext: false }]);
  expect(later.local.autoplayNext).toBe(false);
  expect(later.state).toEqual({ uploaded: true, dirty: false });
});

test('a failed save stays dirty for the next start', async () => {
  const h = harness({ settings: defaults(), stored: true }, defaults(), { uploaded: true, dirty: false });
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  h.reachable(false);
  h.local = { ...h.local, stillWatching: 0 };
  sync.changed();
  await h.fire();
  expect(h.state.dirty).toBe(true);
});

test('a Kids account gets brain rot mode turned off', async () => {
  const h = harness({ settings: defaults(), stored: true, kid: true }, defaults(), { uploaded: true, dirty: false });
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  h.local = { ...h.local, brainRot: { ...h.local.brainRot, show: 'corner' } };
  sync.changed();
  await h.fire();
  expect(h.remote?.settings.brainRot.show).toBe('off');
  expect(h.local.brainRot.show).toBe('off');
});

test('stopping sends a waiting change and applies nothing after', async () => {
  const h = harness({ settings: defaults(), stored: true }, defaults(), { uploaded: true, dirty: false });
  const sync = new AppSettingsSync(h.host);
  await sync.start();
  h.local = { ...h.local, skipCredits: 'automatic' };
  sync.changed();
  sync.stop();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(h.saves.map(s => s.skipCredits)).toEqual(['automatic']);
  expect(h.state.dirty).toBe(false);
});
