// App settings: the viewer's Settings choices that Ether keeps on the server (GET/PUT
// /vela/v0/app-settings), so they follow the viewer to every device and the owner can change them
// from the console. The server's copy wins; the device keeps the last copy for offline use. The first
// time a viewer signs in to a server that has none yet, the device uploads what it already had. A
// server without app settings (an older Ether, Plex, Jellyfin) answers null, and the choices stay on
// this device as before.
import { sideClipSettings, type SideClipSettings } from './side-clip';
import { storedPlayerSettings, type SkipMode, type StoredPlayerSettings } from './store/player-settings';
import { streamingSettings, type StreamingQuality } from './streaming';

/** The server's document, field for field. */
export interface AppSettings {
  streamingQualityWifi: StreamingQuality;
  streamingQualityMobile: StreamingQuality;
  autoplayNext: boolean;
  /** Ask "Are you still watching?" after this many episodes in a row; 0 never asks. */
  stillWatching: 0 | 3 | 5;
  skipIntro: SkipMode;
  skipCredits: SkipMode;
  skipRecap: SkipMode;
  hideSpoilers: { stills: boolean; summaries: boolean; names: boolean };
  brainRot: {
    show: SideClipSettings['mode'];
    corner: SideClipSettings['corner'];
    side: SideClipSettings['side'];
    size: SideClipSettings['size'];
    quality: SideClipSettings['quality'];
    /** Attention span in minutes; 0 shows the clip right away. */
    delay: SideClipSettings['delayMinutes'];
    url: string;
  };
}

/** GET and PUT answer the settings, whether anyone saved them yet, and whether the viewer is a Kids account. */
export interface ServerAppSettings {
  settings: AppSettings;
  stored: boolean;
  kid: boolean;
}

/** The player choices app settings cover. */
export type AppPlayerSettings = Pick<StoredPlayerSettings, 'streaming' | 'autoplayNext' | 'stillWatchingAfter' | 'skipIntro' | 'skipCredits' | 'skipRecap' | 'episodeSpoilers'>;

/** This device's choices as the server's document. */
export function appSettingsFrom(player: AppPlayerSettings, clip: SideClipSettings): AppSettings {
  return {
    streamingQualityWifi: player.streaming.wifi,
    streamingQualityMobile: player.streaming.mobile,
    autoplayNext: player.autoplayNext,
    stillWatching: player.stillWatchingAfter === 0 || player.stillWatchingAfter === 5 ? player.stillWatchingAfter : 3,
    skipIntro: player.skipIntro,
    skipCredits: player.skipCredits,
    skipRecap: player.skipRecap,
    hideSpoilers: {
      stills: player.episodeSpoilers.hideEpisodeStills,
      summaries: player.episodeSpoilers.hideEpisodeSummaries,
      names: player.episodeSpoilers.hideEpisodeNames,
    },
    brainRot: { show: clip.mode, corner: clip.corner, side: clip.side, size: clip.size, quality: clip.quality, delay: clip.delayMinutes, url: clip.link },
  };
}

/** The server's document as this device's choices, read defensively: anything unknown is the default. */
export function appSettingsParts(value: unknown): { player: AppPlayerSettings; clip: SideClipSettings } {
  const doc = record(value);
  const spoilers = record(doc.hideSpoilers);
  const rot = record(doc.brainRot);
  const player = storedPlayerSettings({
    streaming: streamingSettings({ wifi: doc.streamingQualityWifi, mobile: doc.streamingQualityMobile }),
    autoplayNext: doc.autoplayNext,
    stillWatchingAfter: doc.stillWatching,
    skipIntro: doc.skipIntro,
    skipCredits: doc.skipCredits,
    skipRecap: doc.skipRecap,
    episodeSpoilers: { hideEpisodeStills: spoilers.stills, hideEpisodeSummaries: spoilers.summaries, hideEpisodeNames: spoilers.names },
  });
  const clip = sideClipSettings(JSON.stringify({
    mode: rot.show, corner: rot.corner, side: rot.side, size: rot.size, quality: rot.quality, delayMinutes: rot.delay,
    ...(typeof rot.url === 'string' ? { link: rot.url } : {}),
  }));
  return {
    player: {
      streaming: player.streaming, autoplayNext: player.autoplayNext, stillWatchingAfter: player.stillWatchingAfter,
      skipIntro: player.skipIntro, skipCredits: player.skipCredits, skipRecap: player.skipRecap, episodeSpoilers: player.episodeSpoilers,
    },
    clip,
  };
}

/** A server reply, or null when it is not one. */
export function serverAppSettings(value: unknown): ServerAppSettings | null {
  const reply = record(value);
  if (!reply.settings || typeof reply.settings !== 'object') return null;
  const { player, clip } = appSettingsParts(reply.settings);
  return { settings: appSettingsFrom(player, clip), stored: reply.stored === true, kid: reply.kid === true };
}

export const sameAppSettings = (a: AppSettings, b: AppSettings) => JSON.stringify(a) === JSON.stringify(b);

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

/** What the sync keeps on the device for one viewer of one server. */
export interface AppSettingsSyncState {
  /** This device already sent its own choices once (or took the server's). */
  uploaded: boolean;
  /** A change the server has not heard of yet (made offline, or its save failed). */
  dirty: boolean;
}

export interface AppSettingsSyncHost {
  /** The server's copy; null when the server keeps none. Throws when the server cannot be reached. */
  fetch(): Promise<ServerAppSettings | null>;
  /** Saves the whole document; null when the server keeps none. Throws when it cannot be reached. */
  save(settings: AppSettings): Promise<ServerAppSettings | null>;
  /** The device's current choices. */
  local(): AppSettings;
  /** Puts the server's choices on the device (its offline copy included). */
  apply(settings: AppSettings): void;
  readState(): AppSettingsSyncState;
  writeState(state: AppSettingsSyncState): void;
  setTimer?(run: () => void, ms: number): unknown;
  clearTimer?(timer: unknown): void;
}

/**
 * Where the viewer's choices live: `starting` until the server answers, `server` while it keeps
 * them, `device` when it keeps none (they stay on this device), `offline` when it could not be
 * reached (changes are sent at the next start).
 */
export type AppSettingsSyncMode = 'starting' | 'server' | 'device' | 'offline';

/** Waits this long after the last change before saving, so typing a link sends one request. */
export const APP_SETTINGS_SAVE_DELAY_MS = 1000;

/** One viewer of one server: the server wins, the device uploads once, and older servers keep the device's choices. */
export class AppSettingsSync {
  mode: AppSettingsSyncMode = 'starting';
  private timer: unknown;
  private applying = false;
  private stopped = false;
  private last: string;

  constructor(private readonly host: AppSettingsSyncHost) {
    this.last = JSON.stringify(host.local());
  }

  /** Reads the server's copy and settles where the choices live. */
  async start(): Promise<void> {
    let reply: ServerAppSettings | null;
    try {
      reply = await this.host.fetch();
    } catch {
      if (!this.stopped) this.mode = 'offline';
      return;
    }
    if (this.stopped) return;
    if (!reply) {
      this.mode = 'device';
      return;
    }
    const state = this.host.readState();
    if (state.dirty || (!reply.stored && !state.uploaded)) {
      // The device's choices go up: its first sign-in here, or changes the server missed.
      this.mode = 'server';
      await this.send(false);
      return;
    }
    this.mode = 'server';
    this.put(reply.settings);
    this.host.writeState({ uploaded: true, dirty: false });
  }

  /** The viewer changed something on this device. */
  changed(): void {
    if (this.applying || this.stopped) return;
    const now = JSON.stringify(this.host.local());
    if (now === this.last) return;
    this.last = now;
    if (this.mode === 'device') return;
    this.host.writeState({ ...this.host.readState(), dirty: true });
    if (this.mode !== 'server') return;
    this.cancel();
    this.timer = (this.host.setTimer ?? ((run, ms) => setTimeout(run, ms)))(() => {
      this.timer = undefined;
      void this.send(true);
    }, APP_SETTINGS_SAVE_DELAY_MS);
  }

  /** The viewer or server changed: a waiting save is sent now, and nothing more is applied. */
  stop(): void {
    const pending = this.timer !== undefined;
    this.cancel();
    if (pending && this.mode === 'server') void this.send(false);
    this.stopped = true;
  }

  private cancel(): void {
    if (this.timer === undefined) return;
    (this.host.clearTimer ?? (timer => clearTimeout(timer as ReturnType<typeof setTimeout>)))(this.timer);
    this.timer = undefined;
  }

  private async send(debounced: boolean): Promise<void> {
    const sent = this.host.local();
    let reply: ServerAppSettings | null;
    try {
      reply = await this.host.save(sent);
    } catch {
      return; // Still dirty: sent at the next start.
    }
    if (!reply) {
      if (!this.stopped) this.mode = 'device';
      return;
    }
    const current = this.host.readState();
    // A change made while this save was on its way stays dirty for the next save.
    const newer = debounced && JSON.stringify(this.host.local()) !== JSON.stringify(sent);
    this.host.writeState({ uploaded: true, dirty: current.dirty && newer });
    if (this.stopped) return;
    // The server turns brain rot mode off for a Kids account. Nothing else is put back, so a link
    // being typed is never replaced under the viewer's fingers.
    if (reply.settings.brainRot.show !== sent.brainRot.show && reply.settings.brainRot.show === 'off') {
      const local = this.host.local();
      this.put({ ...local, brainRot: { ...local.brainRot, show: 'off' } });
    }
  }

  private put(settings: AppSettings): void {
    this.applying = true;
    try {
      this.host.apply(settings);
    } finally {
      this.applying = false;
    }
    this.last = JSON.stringify(this.host.local());
  }
}
