import type * as V from '../wire';
import { hasViewerPlaylists } from '../adapter/capabilities';
import { artworkURL } from '../discovery/artwork';
import { entry } from '../discovery/models';
import type { CollectionModel, PlaylistModel } from '../models';
import type { Session } from './session';
import { failed, idle, loading, ready, type Loadable, type StateBox } from './state';
import type { VelaState } from './index';

export interface PlaylistsState {
  list: Loadable<PlaylistModel[]>;
  memberships: Record<string, Loadable<V.TitlePlaylistMembership[]>>;
  notice: string;
}

export const initialPlaylists: PlaylistsState = { list: idle(), memberships: {}, notice: '' };

function failureMessage(error: unknown): string {
  const code = typeof error === 'object' && error && 'detail' in error
    ? (error as { detail?: { code?: string } }).detail?.code : '';
  if (code === 'playlist_read_only') return 'Smart playlists can’t be changed.';
  if (code === 'playlist_too_large') return 'That playlist has reached its entry limit.';
  if (code === 'unsupported_kind') return 'That title type can’t be added to a playlist.';
  return 'The playlist change couldn’t be saved. Your previous list has been restored.';
}

export class Playlists {
  private readonly reads = new Map<string, { items: V.RowEntry[]; cursor?: string; continuation: V.Page<never>['continuation'] }>();

  constructor(
    private readonly box: StateBox<VelaState>,
    private readonly session: Session,
    private readonly artWidth: () => number,
  ) {
    session.onReset(() => {
      this.reads.clear();
      this.box.update('playlists', () => initialPlaylists);
    });
  }

  get available(): boolean {
    return this.box.get().ownerFeatures.playlistsAvailable === true;
  }

  clearNotice(): void { this.box.update('playlists', state => ({ ...state, notice: '' })); }

  private api(connection: Awaited<ReturnType<Session['ready']>>) {
    const { adapter } = connection;
    if (!this.available || !hasViewerPlaylists(adapter)) throw new Error('Playlists are unavailable');
    return adapter;
  }

  private notice(error: unknown): void {
    this.box.update('playlists', state => ({ ...state, notice: failureMessage(error) }));
  }

  async load(): Promise<void> {
    const epoch = this.session.epoch;
    if (!this.available) return;
    const previous = this.box.get().playlists.list;
    this.box.update('playlists', state => ({ ...state, list: loading(previous) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      const api = this.api(connection);
      const items: V.PlaylistCard[] = [];
      let cursor: string | undefined;
      const seen = new Set<string>();
      do {
        const page = await api.playlists(cursor, 100);
        if (epoch !== this.session.epoch) return;
        items.push(...page.items);
        if (page.continuation !== 'more') break;
        if (!page.nextCursor || seen.has(page.nextCursor)) throw new Error('Invalid playlist continuation');
        seen.add(page.nextCursor); cursor = page.nextCursor;
      } while (true);
      const images = await connection.images();
      if (epoch !== this.session.epoch) return;
      const models = items.map(item => {
        const card = entry({ id: item.id, kind: 'playlist', name: item.name, artwork: item.artwork, targetId: item.id, itemCount: item.itemCount, receiptToken: '' }, images, this.artWidth());
        return { id: item.id, name: item.name, poster: card.poster, posterFit: card.posterFit, backdrop: card.backdrop, itemCount: item.itemCount,
          smart: item.smart, updatedAt: item.updatedAt } satisfies PlaylistModel;
      });
      this.box.update('playlists', state => ({ ...state, list: ready(models) }));
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('playlists', state => ({ ...state, list: failed(error, previous) }));
    }
  }

  async memberships(titleId: string, refresh = false): Promise<void> {
    const epoch = this.session.epoch;
    if (!this.available) return;
    const previous = this.box.get().playlists.memberships[titleId];
    if (!refresh && previous && previous.load !== 'failed') return;
    this.box.update('playlists', state => ({ ...state, memberships: { ...state.memberships, [titleId]: loading(previous) } }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      const answer = await this.api(connection).titlePlaylists(titleId);
      if (epoch !== this.session.epoch) return;
      this.box.update('playlists', state => ({ ...state, memberships: { ...state.memberships, [titleId]: ready(answer.items) } }));
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('playlists', state => ({ ...state, memberships: { ...state.memberships, [titleId]: failed(error, previous) } }));
    }
  }

  async create(name: string, titleId?: string): Promise<string | null> {
    const epoch = this.session.epoch;
    const trimmed = name.trim();
    if (!trimmed) return null;
    const before = this.box.get().playlists;
    const temporary = `optimistic:${this.session.key()}`;
    const optimistic: PlaylistModel = { id: temporary, name: trimmed, poster: '', backdrop: '', itemCount: titleId ? 1 : 0, smart: false, updatedAt: '' };
    this.box.update('playlists', state => ({ ...state, list: ready([...(state.list.value ?? []), optimistic]) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return null;
      const created = await this.api(connection).createPlaylist({ idempotencyKey: this.session.key(), name: trimmed, ...(titleId ? { titleIds: [titleId] } : {}) });
      if (epoch !== this.session.epoch) return null;
      await this.load();
      if (epoch !== this.session.epoch) return null;
      if (titleId) await this.memberships(titleId, true);
      return epoch === this.session.epoch ? created.id : null;
    } catch (error) {
      if (epoch !== this.session.epoch) return null;
      this.box.update('playlists', state => ({ ...state, list: before.list, memberships: before.memberships, notice: failureMessage(error) }));
      return null;
    }
  }

  async setMembership(titleId: string, playlistId: string, add: boolean): Promise<void> {
    const epoch = this.session.epoch;
    const known = this.box.get().playlists.memberships[titleId];
    const before = known?.value ?? [];
    const membership = before.find(item => item.id === playlistId);
    if (!membership || membership.smart) return;
    const next = before.map(item => item.id !== playlistId ? item : { ...item, entryIds: add ? [`optimistic:${this.session.key()}`] : [] });
    this.box.update('playlists', state => ({ ...state, memberships: { ...state.memberships, [titleId]: ready(next) } }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      const api = this.api(connection);
      if (add) await api.addPlaylistEntries(playlistId, { idempotencyKey: this.session.key(), titleIds: [titleId] });
      else await Promise.all(membership.entryIds.map(entryId => api.removePlaylistEntry(playlistId, entryId, { idempotencyKey: this.session.key() })));
      if (epoch !== this.session.epoch) return;
      await Promise.all([this.memberships(titleId, true), this.load()]);
      if (epoch !== this.session.epoch) return;
      if (this.box.get().collections[playlistId]) await this.open(playlistId);
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('playlists', state => ({ ...state, memberships: { ...state.memberships, [titleId]: known ?? ready(before) }, notice: failureMessage(error) }));
    }
  }

  /** `refresh`: read the first page again (a like changed the Favorites list). */
  async open(id: string, more = false, refresh = false): Promise<void> {
    const epoch = this.session.epoch;
    const current = this.box.get().collections[id];
    if (current?.load === 'loading' || current?.value && !more && !refresh && current.load !== 'failed') return;
    if (refresh) this.reads.delete(id);
    const previous = more ? this.reads.get(id) : undefined;
    if (more && previous?.continuation !== 'more') return;
    this.box.update('collections', collections => ({ ...collections, [id]: loading(current) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      const answer = await this.api(connection).playlist(id, previous?.cursor, 100);
      if (epoch !== this.session.epoch) return;
      const items = [...(previous?.items ?? []), ...answer.items];
      this.reads.set(id, { items, cursor: answer.nextCursor, continuation: answer.continuation });
      const images = await connection.images();
      if (epoch !== this.session.epoch) return;
      const model: CollectionModel = { id, kind: 'playlist', name: answer.collection.name, smart: !!answer.collection.smart, summary: answer.collection.summary ?? '',
        entryCount: answer.collection.entryCount ?? items.length, items: items.map(item => ({ ...entry(item, images, this.artWidth()), entryId: item.entryId })),
        more: answer.continuation === 'more', complete: answer.continuation === 'exhausted' };
      this.box.update('collections', collections => ({ ...collections, [id]: ready(model) }));
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('collections', collections => ({ ...collections, [id]: failed(error, current) }));
    }
  }

  async rename(id: string, name: string): Promise<void> {
    const epoch = this.session.epoch;
    const trimmed = name.trim(); if (!trimmed) return;
    const beforeList = this.box.get().playlists.list;
    const beforeCollection = this.box.get().collections[id];
    this.box.update('playlists', state => ({ ...state, list: ready((state.list.value ?? []).map(item => item.id === id ? { ...item, name: trimmed } : item)) }));
    if (beforeCollection?.value) this.box.update('collections', collections => ({ ...collections, [id]: ready({ ...beforeCollection.value!, name: trimmed }) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      await this.api(connection).renamePlaylist(id, { idempotencyKey: this.session.key(), name: trimmed });
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('playlists', state => ({ ...state, list: beforeList, notice: failureMessage(error) }));
      this.box.update('collections', collections => ({ ...collections, [id]: beforeCollection! }));
    }
  }

  /** Edit a playlist's name and description in one save. */
  async edit(id: string, change: { name: string; summary: string }): Promise<boolean> {
    const epoch = this.session.epoch;
    const name = change.name.trim(); if (!name) return false;
    const summary = change.summary.trim();
    const beforeList = this.box.get().playlists.list;
    const beforeCollection = this.box.get().collections[id];
    this.box.update('playlists', state => ({ ...state, list: ready((state.list.value ?? []).map(item => item.id === id ? { ...item, name } : item)) }));
    if (beforeCollection?.value) this.box.update('collections', collections => ({ ...collections, [id]: ready({ ...beforeCollection.value!, name, summary }) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return false;
      await this.api(connection).renamePlaylist(id, { idempotencyKey: this.session.key(), name, summary });
      return epoch === this.session.epoch;
    } catch (error) {
      if (epoch !== this.session.epoch) return false;
      this.box.update('playlists', state => ({ ...state, list: beforeList, notice: failureMessage(error) }));
      if (beforeCollection) this.box.update('collections', collections => ({ ...collections, [id]: beforeCollection }));
      return false;
    }
  }

  async delete(id: string): Promise<boolean> {
    const epoch = this.session.epoch;
    const before = this.box.get().playlists.list;
    this.box.update('playlists', state => ({ ...state, list: ready((state.list.value ?? []).filter(item => item.id !== id)) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return false;
      await this.api(connection).deletePlaylist(id, { idempotencyKey: this.session.key() });
      return epoch === this.session.epoch;
    } catch (error) {
      if (epoch !== this.session.epoch) return false;
      this.box.update('playlists', state => ({ ...state, list: before, notice: failureMessage(error) }));
      return false;
    }
  }

  async removeEntry(id: string, entryId: string): Promise<void> {
    const epoch = this.session.epoch;
    const before = this.box.get().collections[id]; if (!before?.value || before.value.smart) return;
    const value = { ...before.value, items: before.value.items.filter(item => item.entryId !== entryId), entryCount: Math.max(0, (before.value.entryCount ?? before.value.items.length) - 1) };
    this.box.update('collections', collections => ({ ...collections, [id]: ready(value) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      await this.api(connection).removePlaylistEntry(id, entryId, { idempotencyKey: this.session.key() });
      if (epoch === this.session.epoch) await this.load();
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('collections', collections => ({ ...collections, [id]: before })); this.notice(error);
    }
  }

  async moveEntry(id: string, entryId: string, afterEntryId: string | null): Promise<void> {
    const epoch = this.session.epoch;
    const before = this.box.get().collections[id]; if (!before?.value || before.value.smart) return;
    const item = before.value.items.find(card => card.entryId === entryId); if (!item) return;
    const items = before.value.items.filter(card => card.entryId !== entryId);
    const anchor = afterEntryId === null ? -1 : items.findIndex(card => card.entryId === afterEntryId);
    if (afterEntryId !== null && anchor < 0) return;
    items.splice(anchor + 1, 0, item);
    this.box.update('collections', collections => ({ ...collections, [id]: ready({ ...before.value!, items }) }));
    try {
      const connection = await this.session.ready();
      if (epoch !== this.session.epoch) return;
      await this.api(connection).movePlaylistEntry(id, entryId, { idempotencyKey: this.session.key(), afterEntryId });
    } catch (error) {
      if (epoch !== this.session.epoch) return;
      this.box.update('collections', collections => ({ ...collections, [id]: before })); this.notice(error);
    }
  }
}
