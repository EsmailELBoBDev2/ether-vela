import { rowOf, type GridCard, type GridFocus, type GridKey, type GridShape, type GridTarget } from './grid-focus';

export const GRID_INTENT = 'vela-grid-intent';
export const GRID_POSITION = 'vela-grid-position';
const PREFETCH_ROWS = 12;

export function stepGridIntent(target: GridTarget, direction: string, shape: GridShape): GridTarget {
  switch (direction) {
    case 'up': return { ...target, row: Math.max(0, target.row - 1) };
    case 'down': return { ...target, row: shape.more ? target.row + 1 : Math.min(target.row + 1, rowOf(shape.total - 1, shape.columns)) };
    case 'left': return { ...target, column: Math.max(0, target.column - 1) };
    case 'right': return { ...target, column: Math.min(shape.columns - 1, target.column + 1) };
    default: return target;
  }
}

/** Mount the destination viewport and keep one previous row if it still owns native focus. */
export function gridIntentRows(center: number, keep: number | undefined, total: number): number[] {
  const first = Math.max(0, center - 2);
  const end = Math.min(total, center + 2);
  const rows = Array.from({ length: Math.max(0, end - first) }, (_, i) => first + i);
  if (keep !== undefined && keep < total && !rows.includes(keep)) rows.push(keep);
  return rows.sort((a, b) => a - b);
}

interface IntentWindow {
  center: number;
  focused?: number;
}

/** Native reports which control received the event. The shared grid owns the latest destination
 * and only requests focus when that exact cell exists. A late commit can never choose a nearer row. */
export function gridIntentFocus(options: {
  window(value: IntentWindow): void;
  page?(): void;
  later(run: () => void): void;
}): GridFocus {
  let shape: GridShape = { columns: 1, shown: 0, total: 0 };
  const cards = new Map<number, GridCard>();
  const tags = new Map<number, number>();
  let pending: GridTarget | null = null;
  let focused: number | undefined;
  let requested: number | undefined;
  let pageAt: number | undefined;
  let latestWindow: IntentWindow = { center: 0 };
  let scheduled = false;

  const renderWindow = (center: number, selected?: number) => {
    const keep = selected !== undefined && (selected < center - 2 || selected > center + 1) ? selected : undefined;
    if (center === latestWindow.center && keep === latestWindow.focused) return;
    latestWindow = { center, focused: keep };
    options.window(latestWindow);
  };
  const indexFor = ({ row, column }: GridTarget): number | undefined => {
    const start = row * shape.columns;
    return start >= shape.total ? undefined : Math.min(start + column, shape.total - 1);
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    options.later(() => {
      scheduled = false;
      const target = pending;
      if (!target) return;
      const end = rowOf(shape.total - 1, shape.columns);
      if (shape.more && target.row + PREFETCH_ROWS >= end && pageAt !== shape.total) {
        pageAt = shape.total;
        options.page?.();
      }
      renderWindow(Math.min(target.row, end), focused === undefined ? undefined : rowOf(focused, shape.columns));
      const index = indexFor(target);
      if (index === undefined) return;
      if (index === focused && requested === undefined) {
        pending = null;
        return;
      }
      if (requested === index) return;
      const card = cards.get(index);
      if (!card) return;
      requested = index;
      if (card.requestTVFocus) card.requestTVFocus();
      else card.focus?.();
    });
  };
  return {
    shape(next) {
      if (next.columns !== shape.columns || next.total < shape.total) {
        pending = null;
        requested = undefined;
        pageAt = undefined;
        renderWindow(focused === undefined ? 0 : rowOf(focused, next.columns));
      }
      shape = next;
      if (pending) {
        if (!shape.more) pending = { ...pending, row: Math.min(pending.row, rowOf(shape.total - 1, shape.columns)) };
        schedule();
      }
    },
    register(index, card, tag) {
      cards.set(index, card);
      if (tag !== null) tags.set(tag, index);
      if (pending && indexFor(pending) === index) schedule();
      return () => {
        if (cards.get(index) !== card) return;
        cards.delete(index);
        if (tag !== null && tags.get(tag) === index) tags.delete(tag);
      };
    },
    focused(index) {
      focused = index;
      if (index === requested) requested = undefined;
      if (pending && indexFor(pending) === index && requested === undefined) pending = null;
      if (pending) schedule();
      else renderWindow(rowOf(index, shape.columns), rowOf(index, shape.columns));
    },
    blurred(index) {
      // Native focus/blur can straddle a frame. A requested arrival keeps the old anchor alive.
      options.later(() => {
        if (focused !== index) return;
        focused = undefined;
        if (requested === undefined) pending = null;
      });
    },
    key(event: GridKey) {
      if (event.eventKeyAction !== 0) return false;
      const from = event.focusTag === undefined ? undefined : tags.get(event.focusTag);
      if (!event.gridIntent || from === undefined || !shape.total) {
        if (pending && from !== undefined) pending = null;
        return false;
      }
      focused ??= from;
      const base = pending ?? { row: rowOf(from, shape.columns), column: from % shape.columns };
      const target = stepGridIntent(base, event.eventType ?? '', shape);
      if (target === base) return false;
      pending = target;
      schedule();
      return true;
    },
    get pending() { return pending; },
  };
}
