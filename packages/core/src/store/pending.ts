// Follow partial title details or shelves while the title is on screen, with bounded backoff.
import type * as V from '../wire';

const MAX_READS = 5;
// Five retries at Ether's 2 s hint reach only 26.375 s. A sixth covers slower shelves.
const MAX_RELATED_READS = 6;
const DEFAULT_REFRESH_MS = 2000;
const BACKOFF = 1.5;

interface Follow {
  reads: number;
  timer?: ReturnType<typeof setTimeout>;
}

export class PendingTitles {
  private readonly viewers = new Map<string, { count: number; controller: AbortController }>();
  private readonly follows = new Map<string, Follow>();

  /** `reread` reads again in place and reports its answer back through `answered`. */
  constructor(
    private readonly reread: (id: string, signal: AbortSignal) => void,
    private readonly schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> = (fn, ms) => setTimeout(fn, ms),
  ) {}

  /** A title page is on screen; call the returned function when it leaves. */
  view(id: string): () => void {
    const viewer = this.viewers.get(id) ?? { count: 0, controller: new AbortController() };
    viewer.count++;
    this.viewers.set(id, viewer);
    let released = false;
    return () => {
      if (released || this.viewers.get(id) !== viewer) return;
      released = true;
      if (--viewer.count > 0) return;
      viewer.controller.abort();
      this.viewers.delete(id);
      this.stop(id);
    };
  }

  /** The server answered for a title: follow it while parts are pending and it is on screen. */
  answered(id: string, answer: V.PartialAnswer & Pick<V.TitleDetail, 'titleDetailsPending'>): void {
    const pending = answer.pending ?? [];
    const viewer = this.viewers.get(id);
    if (!viewer || (!pending.length && answer.titleDetailsPending !== true)) {
      this.stop(id);
      return;
    }
    const follow = this.follows.get(id) ?? { reads: 0 };
    if (follow.timer) clearTimeout(follow.timer);
    if (follow.reads >= (pending.includes('related') ? MAX_RELATED_READS : MAX_READS)) return;
    const base = Number.isFinite(answer.refreshAfterMs) && answer.refreshAfterMs! > 0 ? answer.refreshAfterMs! : DEFAULT_REFRESH_MS;
    const delay = base * BACKOFF ** follow.reads;
    follow.timer = this.schedule(() => {
      follow.timer = undefined;
      follow.reads++;
      this.reread(id, viewer.controller.signal);
    }, delay);
    this.follows.set(id, follow);
  }

  /** The session changed: nothing read for it is followed. */
  clear(): void {
    for (const viewer of this.viewers.values()) viewer.controller.abort();
    this.viewers.clear();
    for (const id of this.follows.keys()) this.stop(id);
  }

  private stop(id: string): void {
    const follow = this.follows.get(id);
    if (follow?.timer) clearTimeout(follow.timer);
    this.follows.delete(id);
  }
}
