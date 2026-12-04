import { hasOfflineProgress, type OfflineProgressEntry } from '../../adapter/capabilities';
import { randomId } from '../../protocol/id';
import type * as V from '../../wire';
import type { DownloadRecord, DownloadsState } from '../downloads';
import type { VelaState } from '../index';
import { isOfflinePlayback } from '../playback/offline';
import type { Session } from '../session';
import type { StateBox } from '../state';

export interface DownloadProgressObservation {
  titleId: string;
  positionSeconds: number;
  durationSeconds?: number;
  completed?: boolean;
  observedAt?: V.Timestamp;
}

interface ProgressStorage {
  supported: boolean;
  item(titleId: string): DownloadRecord | undefined;
  writing(): Promise<void>;
  commit(items: DownloadRecord[], outbox: OfflineProgressEntry[]): Promise<void>;
}

export function offlineProgressSuperseded(entry: OfflineProgressEntry, watch: V.WatchState | undefined): boolean {
  if (entry.completed && watch?.played) return true;
  if (watch?.lastViewedAt) return Date.parse(watch.lastViewedAt) >= Date.parse(entry.observedAt);
  return !entry.baseline || (watch?.positionSeconds ?? 0) !== entry.baseline.positionSeconds ||
    (watch?.played ?? false) !== entry.baseline.played;
}

/** Coalesces local cursor reports and replays them using the shared download snapshot writer. */
export class DownloadsProgress {
  private replaying?: Promise<void>;

  constructor(
    private readonly box: StateBox<VelaState>,
    private readonly session: Session,
    private readonly storage: ProgressStorage,
  ) {}

  private get state(): DownloadsState {
    return this.box.get().downloads;
  }

  /** Record local/offline watch progress into the download record and the progress outbox (one entry per server, viewer and title). */
  async recordProgress(params: DownloadProgressObservation): Promise<void> {
    const record = this.storage.item(params.titleId);
    if (!record || !Number.isFinite(params.positionSeconds)) return;
    const { serverId, viewerId } = record;
    const duration = params.durationSeconds ?? record?.title.durationSeconds ?? 0;
    const position = Math.max(0, params.positionSeconds);
    const observedAt = params.observedAt ?? new Date().toISOString();
    const existingOutbox = this.state.outbox.find(entry =>
      entry.serverId === serverId && entry.viewerId === viewerId && entry.titleId === params.titleId);
    // Once a title has reached its natural end offline, never un-watch it in the coalesced outbox entry.
    const completed = (params.completed === true) || (existingOutbox?.completed === true);
    if (existingOutbox && (Date.parse(existingOutbox.observedAt) > Date.parse(observedAt) ||
        (existingOutbox.positionSeconds === position && existingOutbox.completed === completed))) return;
    const nextEntry: OfflineProgressEntry = {
      serverId,
      viewerId,
      titleId: params.titleId,
      positionSeconds: position,
      durationSeconds: duration,
      completed,
      observedAt,
      idempotencyKey: `offline-watch-${params.titleId}-${randomId()}`,
      baseline: existingOutbox?.baseline ?? record?.baselineWatch,
    };
    const outbox = [
      ...this.state.outbox.filter(entry =>
        !(entry.serverId === serverId && entry.viewerId === viewerId && entry.titleId === params.titleId)),
      nextEntry,
    ];
    const allItems = this.state.allItems.map(item => {
      if (item.serverId !== serverId || item.viewerId !== viewerId || item.titleId !== params.titleId) return item;
      const played = item.title.watch?.played || completed;
      return {
        ...item,
        title: {
          ...item.title,
          watch: {
            positionSeconds: completed ? 0 : position,
            played,
            favorite: item.title.watch?.favorite ?? false,
            watchlisted: item.title.watch?.watchlisted ?? false,
            lastViewedAt: observedAt,
          },
        },
      };
    });
    await this.storage.commit(allItems, outbox);
  }

  /** Replay only entries belonging to the authenticated viewer, retaining failed writes for retry. */
  replayProgress(): Promise<void> {
    const { auth, playback } = this.box.get();
    if (!this.storage.supported || auth.phase !== 'signed-in' || !this.state.outbox.length || isOfflinePlayback(playback?.sessionId)) return Promise.resolve();
    return this.replaying ??= this.flushProgress().catch(() => {}).finally(() => { this.replaying = undefined; });
  }

  private async flushProgress(): Promise<void> {
    const { serverId, viewerId } = this.box.get().auth;
    const epoch = this.session.epoch;
    const connection = await this.session.ready();
    const api = connection.adapter;
    if (!hasOfflineProgress(api) || connection.record.id !== serverId ||
        (await this.session.tokens(connection))?.viewer.id !== viewerId) return;
    const stillOnline = () => {
      const auth = this.box.get().auth;
      return this.session.epoch === epoch && auth.phase === 'signed-in' && auth.serverId === serverId && auth.viewerId === viewerId;
    };
    await this.storage.writing();
    for (const entry of this.state.outbox) {
      if (!stillOnline()) return;
      if (entry.serverId !== serverId || entry.viewerId !== viewerId) continue;
      try {
        const watch = (await api.detail(entry.titleId, true)).title.watch;
        if (!stillOnline()) return;
        if (!this.state.outbox.includes(entry)) continue;
        const skip = offlineProgressSuperseded(entry, watch);
        if (!skip) await api.replayWatchProgress(entry.titleId, entry);
        if (!stillOnline()) return;
        const baseline = skip ? watch : {
          positionSeconds: entry.completed ? 0 : entry.positionSeconds,
          played: entry.completed || watch?.played === true,
          lastViewedAt: entry.observedAt,
        };
        const allItems = this.state.allItems.map(item => {
          if (item.serverId !== serverId || item.viewerId !== viewerId || item.titleId !== entry.titleId) return item;
          const title = skip && baseline && this.state.outbox.includes(entry)
            ? { ...item.title, watch: { favorite: false, watchlisted: false, ...item.title.watch, ...baseline } }
            : item.title;
          return { ...item, title, baselineWatch: baseline };
        });
        const outbox = this.state.outbox.filter(pending => pending !== entry).map(pending =>
          pending.serverId === serverId && pending.viewerId === viewerId && pending.titleId === entry.titleId
            ? { ...pending, baseline } : pending);
        await this.storage.commit(allItems, outbox);
      } catch {
        if (!stillOnline()) return;
      }
    }
  }
}
