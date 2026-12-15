import { changeCardWatch, type Change } from './watch-state';
import type { Card, HomeModel, Row } from '../models';
import { matchRows, type Watched } from '../discovery/progress';
import { decide, latest, project, type Mark, type Stop } from './home-progress';

type Source = 'full' | 'shelf' | 'page' | 'batch';
type Shelf = Omit<Row, 'items'>;
interface Member {
  shelf: Shelf;
  row: number;
  index: number;
  card: Card;
  seenAt: number;
  readAt: number;
  restoredAt: number;
}

const same = (a: Shelf, b: Shelf) => a.id === b.id || !!a.key && a.key === b.key;

/** Only a covering read can withdraw membership. A page supplies positive
 * evidence only. The ledger owns positions and the lifetime of each stop. */
export class Membership {
  private readonly members = new Map<string, Member>();
  private readonly pageCutoffs = new Map<string, number>();
  private readonly feedbackCutoffs = new Map<string, number>();
  private readonly removed = new Map<string, number>();
  private readonly stops = new Map<string, Stop>();
  private readonly marks = new Map<string, Mark>();
  private readonly pendingMarks = new Map<{ id: string }, Mark>();

  holdMark(id: string, mark: Mark) {
    const token = { id };
    this.pendingMarks.set(token, mark);
    return () => this.pendingMarks.delete(token);
  }

  clearPendingMarks() {
    this.pendingMarks.clear();
  }

  private drawPendingMarks(model: HomeModel) {
    if (!this.pendingMarks.size) return model;
    const marks = new Map<string, Mark>();
    for (const [token, mark] of this.pendingMarks) marks.set(token.id, mark);
    const value = project(model, 0, new Map(), new Map(), marks, new Map());
    const rows = value.rows.filter(row => row.purpose !== 'continue' || row.surface || row.items.length);
    return rows.length === value.rows.length ? value : { ...value, rows };
  }

  stop(id: string): Readonly<Stop> | undefined {
    return this.stops.get(id);
  }

  stopEntries(): [string, Readonly<Stop>][] {
    return [...this.stops];
  }

  recordStop(id: string, stop: Stop) {
    this.stops.set(id, stop);
  }

  dropStop(id: string) {
    this.stops.delete(id);
  }

  requestStop(stop: Readonly<Stop>, generation: number) {
    const current = this.stops.get(stop.origin.titleId);
    if (current === stop) current.requestedBatch = generation;
  }

  settleStops(generation: number, at: number) {
    for (const stop of this.stops.values()) {
      if (stop.requestedBatch && stop.requestedBatch <= generation) stop.settled ??= at;
    }
  }

  project(model: HomeModel, start: number, places = new Map<string, Watched>()) {
    return project(model, start, this.stops, places, this.marks, this.removed);
  }

  observeProgress(model: HomeModel, start: number, incoming: ReadonlyMap<string, Card>, own?: Watched) {
    const places = new Map<string, Watched>();
    for (const [id, stop] of this.stops) {
      const card = incoming.get(id);
      if (!card) {
        if (!stop.settled || start < stop.settled) places.set(id, stop.winner);
        continue;
      }
      const next = decide(stop, card, start, own);
      if (!next) continue;
      if (next !== stop.winner) {
        stop.winner = next;
        stop.accepted = start;
      }
      places.set(id, next);
    }
    return this.project(model, start, places);
  }

  clear() {
    this.members.clear();
    this.stops.clear();
    this.marks.clear();
    this.removed.clear();
    this.pageCutoffs.clear();
    this.feedbackCutoffs.clear();
  }

  retire(oldest: number, now: number, paging: boolean) {
    let dependent = oldest;
    for (const [id, stop] of this.stops) {
      if (stop.expires <= now && (stop.settled ? oldest > stop.settled : !stop.requestedBatch && !paging && oldest > stop.at)) {
        this.stops.delete(id);
      } else dependent = Math.min(dependent, stop.at);
    }
    for (const [id, mark] of this.marks) if (mark.at < dependent) this.marks.delete(id);
    for (const [id, at] of this.removed) if (at < oldest) this.removed.delete(id);
    for (const [id, at] of this.pageCutoffs) if (at < oldest) this.pageCutoffs.delete(id);
    for (const [id, at] of this.feedbackCutoffs) if (at < oldest) this.feedbackCutoffs.delete(id);
  }

  restore(id: string, at: number) {
    const member = this.members.get(id);
    if (member) member.restoredAt = at;
  }

  private exclusion(card: Card) {
    return Math.max(this.removed.get(card.id) ?? 0, latest(card, this.marks)?.at ?? 0);
  }

  confirm(id: string, change: Change, at: number) {
    if (change.played !== undefined) {
      this.marks.set(id, { at, played: change.played, season: change.season });
    } else {
      this.removed.set(id, Math.max(at, this.removed.get(id) ?? 0));
    }
    for (const [key, member] of this.members) {
      if (member.seenAt < this.exclusion(member.card)) this.members.delete(key);
    }
  }

  /** A covering omission rules out pages through the reply. A later read
   * can still establish membership, even if a page also listed the title. */
  settle({ id, at }: { id: string; at: number }, rows: Row[], readStart: number, replyAt: number) {
    const stop = this.stops.get(id);
    if (stop && !stop.settled && stop.at > at) return;
    const shelves = rows.filter(row => row.purpose === 'continue');
    if (this.record(shelves, readStart, 'full', rows, new Set([id])).has(id)) return;

    this.removed.set(id, Math.max(readStart, this.removed.get(id) ?? 0));
    this.pageCutoffs.set(id, replyAt);
    const member = this.members.get(id);
    if (member && member.readAt < readStart && member.seenAt <= replyAt) this.members.delete(id);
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

  /** Remove excluded cards from the base before the last reader releases the exclusion. */
  exclude(model: HomeModel): HomeModel {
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

  confirmNotInterested(id: string, at: number) {
    this.feedbackCutoffs.set(id, at);
    this.forget(id);
  }

  forget(id: string) {
    this.members.delete(id);
  }

  private record(shelves: Row[], start: number, source: Source, layout: Row[], batch?: Set<string>) {
    const listed = new Set<string>();
    for (const { items, ...shelf } of shelves) {
      const row = Math.max(0, layout.findIndex(r => r.id === shelf.id));
      items.forEach((card, index) => {
        const id = card.id;
        if (batch && !batch.has(id) || listed.has(id)) return;
        listed.add(id);
        const previous = this.members.get(id);
        if (start < this.exclusion(card)) return;
        const stop = this.stops.get(id);
        if (source === 'batch' && (!stop || stop.origin.finished || stop.winner.finished ||
          stop.winner !== stop.origin && !stop.winner.positionSeconds && !!stop.origin.positionSeconds)) return;
        // A page can update the position without replacing the evidence
        // from a full or shelf read. Either response can arrive first.
        const readAt = Math.max(previous?.readAt ?? 0, source === 'page' ? 0 : start);
        if (previous && start < previous.seenAt) {
          previous.readAt = readAt;
          return;
        }
        this.members.set(id, { shelf, row, index, card, seenAt: start, readAt,
          restoredAt: previous?.restoredAt ?? 0 });
      });
    }
    return listed;
  }

  observePage(rows: Row[], start: number, layout: Row[]) {
    const page = rows.map(row => {
      const cutoffs = row.purpose === 'continue' ? this.pageCutoffs : undefined;
      if (!cutoffs?.size && !this.feedbackCutoffs.size) return row;
      const items = row.items.filter(card => start > Math.max(this.feedbackCutoffs.get(card.id) ?? 0, cutoffs?.get(card.id) ?? 0));
      return items.length === row.items.length ? row : { ...row, items };
    });
    this.record(page.filter(row => row.purpose === 'continue'), start, 'page', layout);
    return page;
  }

  observe(rows: Row[], start: number, source: Exclude<Source, 'page'>, held: (card: Card) => boolean,
    layout = rows, batch?: Set<string>, settles?: Set<string>) {
    const shelves = rows.filter(row => row.purpose === 'continue');
    const listed = this.record(shelves, start, source, layout, batch);
    // A paginated prefix can keep the tail in the adopted layout. Retain its
    // existing evidence without making it a new observation.
    if (layout !== rows && (source === 'full' || source === 'shelf')) {
      layout.forEach(({ items, ...shelf }, row) => {
        if (shelf.purpose !== 'continue') return;
        items.forEach(({ id }, index) => {
          if (listed.has(id)) return;
          listed.add(id);
          const member = this.members.get(id);
          if (member && start >= member.seenAt) Object.assign(member, { shelf, row, index });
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
      const card = this.project(one, seenAt, places).rows[0]!.items[0];
      if (!card) continue;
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
    return this.drawPendingMarks(changed || visible.length !== rows.length ? { ...model, rows: visible } : model);
  }
}
