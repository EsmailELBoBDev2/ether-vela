import { changeCardWatch, type Change } from './watch-state';
import type { Card, HomeModel, Row } from '../models';
import { matchRows } from '../discovery/progress';
import { affected, latest, project, type Mark, type Stop } from './home-progress';

export interface Write {
  id: string;
  change: Change;
  at: number;
  targets: Set<string>;
}

type Source = 'full' | 'shelf' | 'page' | 'batch';
type Shelf = Omit<Row, 'items'>;
interface Member {
  shelf: Shelf;
  row: number;
  index: number;
  card: Card;
  seenAt: number;
  source: Source;
  restoredAt: number;
  restoredBy: number;
}

const same = (a: Shelf, b: Shelf) => a.id === b.id || !!a.key && a.key === b.key;

/** Only a covering read can withdraw membership. A page supplies positive
 * evidence only. The ledger owns positions and the lifetime of each stop. */
export class Membership {
  private readonly members = new Map<string, Member>();
  private readonly pendingProjection = new Map<string, Mark>();
  readonly removed = new Map<string, number>();

  constructor(private readonly stops: Map<string, Stop>, private readonly marks: Map<string, Mark>) {}

  clear() {
    this.members.clear();
    this.pendingProjection.clear();
    this.removed.clear();
  }

  targets(id: string, change: Change) {
    const ids = new Set([id]);
    for (const { card } of this.members.values()) if (affected(card, id, change)) ids.add(card.id);
    return ids;
  }

  restore(write: Write, at: number, held: (card: Card) => boolean) {
    for (const member of this.members.values()) {
      if (!affected(member.card, write.id, write.change) || held(member.card)) continue;
      member.restoredBy = Math.max(member.restoredBy, write.at);
      member.restoredAt = at;
    }
  }

  private exclusion(card: Card) {
    return Math.max(this.removed.get(card.id) ?? 0, latest(card, this.marks)?.at ?? 0);
  }

  /** Compare against the original write even if its read started later.
   * A newer choice protects its own card, even within a wider mark. */
  protectedIds(write: Write, rows: Row[]) {
    const ids = this.targets(write.id, write.change);
    for (const id of write.targets) ids.add(id);
    for (const row of rows) for (const card of row.items) {
      if (affected(card, write.id, write.change)) ids.add(card.id);
    }
    for (const id of ids) {
      const stop = this.stops.get(id);
      if (stop && !stop.settled && stop.at > write.at) continue;
      if ((this.members.get(id)?.restoredBy ?? 0) > write.at) continue;
      ids.delete(id);
    }
    return ids;
  }

  /** Keep the scope even when no matching card is known. The covering
   * answer itself can provide a positive observation at the same generation. */
  confirm(write: Write, at: number, rows: Row[] = [], restricted = false) {
    const { id, change } = write;
    const protectedIds = write.at < at ? this.protectedIds(write, rows) : undefined;
    if (protectedIds?.has(id)) return;
    const listed = new Set<string>();
    for (const row of rows) if (row.purpose === 'continue') {
      for (const card of row.items) if (affected(card, id, change)) listed.add(card.id);
    }
    if (change.played !== undefined) {
      if ((this.marks.get(id)?.at ?? 0) > at) return;
      if (restricted) for (const key of listed) protectedIds?.add(key);
      // An older page can be the first thing to identify a stopped title
      // as an episode of this show. Keep the stop's priority in that case too.
      if (protectedIds) for (const [key, stop] of this.stops) {
        if (!stop.settled && stop.at > write.at) protectedIds.add(key);
      }
      const mark = { at, played: change.played, season: change.season, protectedIds };
      this.marks.set(id, mark);
      this.pendingProjection.set(id, mark);
    } else if (!listed.has(id)) {
      this.removed.set(id, Math.max(at, this.removed.get(id) ?? 0));
    }
    for (const [key, member] of this.members) {
      if (!listed.has(key) && member.seenAt < this.exclusion(member.card)) this.members.delete(key);
    }
    return listed;
  }

  /** Use a retained card's place before the page can overwrite its record. */
  page(row: Row): Row {
    if (row.purpose !== 'continue') return row;
    const items = row.items.map(card => {
      const known = this.members.get(card.id);
      return known && same(row, known.shelf) ? known.card : card;
    });
    return { ...row, items };
  }

  /** A reminted key still owns one position. Only the incoming row owns the cursor.
   * A temporary shelf may have leading cards that are missing from the base. */
  append(base: Row[], page: Row[], shown?: Row[]): Row[] {
    const rows = base.slice();
    for (const row of page) {
      const index = row.key ? rows.findIndex(other => other.key === row.key) : -1;
      const previous = rows[index] ?? shown?.find(other => same(row, other));
      const leading = previous?.items ?? [];
      const seen = new Set(leading.map(card => card.id));
      const rest = row.items.filter(card => !seen.has(card.id));
      const next = leading.length ? { ...row, items: [...leading, ...rest] } : row;
      if (index < 0) rows.push(next);
      else rows[index] = next;
    }
    return rows;
  }

  /** Undo and adopted tails can reinsert an old card without any new server evidence.
   * Remove it from the base too, before the last reader releases the exclusion. */
  exclude(model: HomeModel): HomeModel {
    // Apply confirmed marks to the retained layout too. A covering read
    // can settle a write without winning layout or supplying a new hero.
    if (this.pendingProjection.size) {
      model = project(model, 0, this.stops, new Map(), this.pendingProjection, new Map(),
        (card, mark) => (this.members.get(card.id)?.seenAt ?? 0) >= mark.at);
      this.pendingProjection.clear();
    }
    if (!this.removed.size && !this.marks.size) return model;
    let changed = false;
    const rows = model.rows.map(row => {
      if (row.purpose !== 'continue') return row;
      const items = row.items.filter(card => (this.members.get(card.id)?.seenAt ?? 0) >= this.exclusion(card));
      if (items.length === row.items.length) return row;
      changed = true;
      return { ...row, items };
    });
    return changed ? { ...model, rows } : model;
  }

  metadata(id: string, change: Change) {
    const member = this.members.get(id);
    if (!member) return;
    const before = member.card;
    const next = member.card = changeCardWatch(before, id, change);
    return () => { if (member.card === next) member.card = before; };
  }

  forget(id: string) {
    this.members.delete(id);
  }

  observe(rows: Row[], start: number, source: Source, held: (card: Card) => boolean,
    layout = rows, batch?: Set<string>, settles?: Set<string>) {
    const shelves = rows.filter(row => row.purpose === 'continue');
    const listed = new Set<string>();
    for (const { items, ...shelf } of shelves) {
      const row = Math.max(0, layout.findIndex(r => r.id === shelf.id));
      items.forEach((card, index) => {
        const id = card.id;
        if (batch && !batch.has(id) || listed.has(id)) return;
        listed.add(id);
        const previous = this.members.get(id);
        if (start < (previous?.seenAt ?? 0) || start < this.exclusion(card)) return;
        const stop = this.stops.get(id);
        if (source === 'batch' && (!stop || stop.origin.finished || stop.winner.finished ||
          stop.winner !== stop.origin && !stop.winner.positionSeconds && !!stop.origin.positionSeconds)) return;
        this.members.set(id, { shelf, row, index, card, seenAt: start, source,
          restoredAt: previous?.restoredAt ?? 0, restoredBy: previous?.restoredBy ?? 0 });
      });
    }
    if (source === 'page') return;
    // A paginated prefix can keep the tail in the adopted layout. Retain its
    // existing evidence without making it a new observation.
    if (layout !== rows && (source === 'full' || source === 'shelf')) {
      layout.forEach(({ items, ...shelf }, row) => {
        if (shelf.purpose !== 'continue') return;
        items.forEach(({ id }, index) => {
          if (listed.has(id)) return;
          listed.add(id);
          const member = this.members.get(id);
          if (member && start >= member.seenAt) this.members.set(id, { ...member, shelf, row, index });
        });
      });
    }
    for (const [id, member] of this.members) {
      if (listed.has(id) || held(member.card) || start <= member.restoredAt) continue;
      if (source === 'batch' && !settles?.has(id)) continue;
      if (source === 'shelf' && !shelves.some(row => same(row, member.shelf))) continue;
      const stop = this.stops.get(id);
      if (stop && !stop.origin.finished && !settles?.has(id) && (!stop.settled || start <= stop.settled)) continue;
      if (start >= member.seenAt || settles?.has(id)) this.members.delete(id);
    }
  }

  /** The server owns all cursors. A shelf drawn just for retained titles
   * carries no cursor, even when the read that listed them had one. */
  draw(model: HomeModel, held: (card: Card) => boolean): HomeModel {
    const present = new Set<string>();
    let changed = false;
    const rows = model.rows.map(row => {
      if (row.purpose !== 'continue') return row;
      const seen = new Set<string>();
      const items = row.items.filter(card => {
        if (seen.has(card.id)) return false;
        seen.add(card.id);
        present.add(card.id);
        const member = this.members.get(card.id);
        if (member) member.card = card;
        return !held(card);
      });
      if (items.length === row.items.length) return row;
      changed = true;
      return { ...row, items };
    });
    const missing = [...this.members.values()].filter(m => !present.has(m.card.id) && !held(m.card));
    for (const member of missing.sort((a, b) => a.row - b.row || a.index - b.index)) {
      const { shelf, row, index, seenAt } = member;
      const id = member.card.id;
      const stop = this.stops.get(id);
      const places = stop ? new Map([[id, stop.winner]]) : new Map();
      const one = { ...model, hero: [], heroActions: [], rows: [{ ...shelf, items: [member.card] }] };
      const card = project(one, seenAt, this.stops, places, this.marks, this.removed).rows[0]!.items[0];
      if (!card) { this.members.delete(id); continue; }
      member.card = card;
      const shelves = rows.filter(r => r.purpose === 'continue');
      const retained = one.rows[0]!;
      const target = shelves.find(r => same(r, shelf)) ?? (!shelf.key ? matchRows(shelves, [retained]).get(retained) : undefined);
      if (target) {
        const items = target.items.slice();
        items.splice(index, 0, card);
        rows[rows.indexOf(target)] = { ...target, items };
      } else {
        rows.splice(row, 0, { ...shelf, nextCursor: '', continuation: 'exhausted', items: [card] });
      }
      changed = true;
    }
    const visible = rows.filter(row => row.purpose !== 'continue' || row.surface || row.items.length);
    return changed || visible.length !== rows.length ? { ...model, rows: visible } : model;
  }
}
