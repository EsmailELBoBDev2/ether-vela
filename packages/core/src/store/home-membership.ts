import { changeCardWatch, type Change } from './watch-state';
import type { Card, HomeModel, Row } from '../models';
import { matchRows } from '../discovery/progress';
import { affected, project, type Mark, type Stop } from './home-progress';

type Source = 'full' | 'shelf' | 'page' | 'batch';
interface Member {
  shelf: Row;
  row: number;
  index: number;
  card: Card;
  seenAt: number;
  source: Source;
  restoredAt: number;
}

const same = (a: Row, b: Row) => a.id === b.id || !!a.key && a.key === b.key;

/** Only a covering read can withdraw membership. A page supplies positive
 * evidence only. The ledger owns positions and the lifetime of each stop. */
export class Membership {
  private readonly members = new Map<string, Member>();
  readonly removed = new Map<string, number>();

  constructor(private readonly stops: Map<string, Stop>, private readonly marks: Map<string, Mark>) {}

  clear() {
    this.members.clear();
    this.removed.clear();
  }

  restore(id: string, at: number, change: Change) {
    for (const member of this.members.values()) if (affected(member.card, id, change)) member.restoredAt = at;
  }

  confirm(id: string, change: Change, at: number, rows: Row[] = []) {
    const listed = new Set(rows.filter(row => row.purpose === 'continue').flatMap(row => row.items.map(card => card.id)));
    if (!listed.has(id)) this.remove(id, at);
    for (const [key, member] of this.members) {
      if (!listed.has(key) && affected(member.card, id, change)) this.remove(key, at);
    }
  }

  remove(id: string, at: number) {
    if ((this.members.get(id)?.seenAt ?? 0) > at || (this.removed.get(id) ?? 0) > at) return;
    this.members.delete(id);
    this.removed.set(id, at);
  }

  /** A shelf already on screen keeps its leading cards as the server pages it on. */
  page(row: Row, shown: HomeModel | undefined): Row {
    if (row.purpose !== 'continue') return row;
    const previous = shown?.rows.find(other => same(row, other));
    const leading = previous?.items ?? [];
    const kept = new Set(leading.map(card => card.id));
    const rest = row.items.filter(card => !kept.has(card.id)).map(card => {
      const known = this.members.get(card.id);
      return known && same(row, known.shelf) ? known.card : card;
    });
    return { ...row, items: [...leading, ...rest] };
  }

  metadata(id: string, change: Change) {
    const member = this.members.get(id);
    if (!member) return;
    const before = member.card;
    const next = member.card = changeCardWatch(before, id, change);
    return () => { if (member.card === next) member.card = before; };
  }

  filter(before: HomeModel, after: HomeModel) {
    const left = new Set(after.rows.filter(row => row.purpose === 'continue').flatMap(row => row.items.map(card => card.id)));
    for (const row of before.rows) if (row.purpose === 'continue') {
      for (const card of row.items) if (!left.has(card.id)) this.members.delete(card.id);
    }
  }

  forget(id: string) {
    this.members.delete(id);
  }

  observe(rows: Row[], start: number, source: Source, held: (card: Card) => boolean,
    layout = rows, batch?: Set<string>, settles?: Set<string>) {
    const shelves = rows.filter(row => row.purpose === 'continue');
    const listed = new Set<string>();
    for (const shelf of shelves) {
      const row = Math.max(0, layout.findIndex(r => r.id === shelf.id));
      shelf.items.forEach((card, index) => {
        const id = card.id;
        if (batch && !batch.has(id) || listed.has(id)) return;
        listed.add(id);
        const previous = this.members.get(id);
        if (start < (previous?.seenAt ?? 0) || start < (this.removed.get(id) ?? 0)) return;
        const stop = this.stops.get(id);
        if (source === 'batch' && (!stop || stop.origin.finished || stop.winner.finished ||
          stop.winner !== stop.origin && !stop.winner.positionSeconds && !!stop.origin.positionSeconds)) return;
        this.members.set(id, { shelf, row, index, card, seenAt: start, source, restoredAt: previous?.restoredAt ?? 0 });
      });
    }
    if (source === 'page') return;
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
      const target = shelves.find(r => same(r, shelf)) ?? (!shelf.key ? matchRows(shelves, [shelf]).get(shelf) : undefined);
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
