// Ranking receipts supplied by the UI. Ether derives play rewards from watch events.
import { hasInteractions } from '../adapter/capabilities';
import { InteractionQueue } from '../telemetry';
import type { Session } from './session';

export type ReceiptKind = 'visible' | 'selected';

const BATCH = 16;

export class Receipts {
  private queue: InteractionQueue | undefined;
  private lifetime = new AbortController();
  private seen = new Map<string, Set<ReceiptKind>>();
  reportVisible = this.impressionReporter();

  constructor(private readonly session: Session) {
    session.onReset(() => {
      this.lifetime.abort();
      this.lifetime = new AbortController();
      this.queue = undefined;
      this.seen.clear();
      this.reportVisible = this.impressionReporter();
    });
  }

  /** The host captures this function alongside the viewer's rendered cards. */
  private impressionReporter() {
    const { signal } = this.lifetime;
    return (receipt: string, visibleMilliseconds: number) => {
      if (!signal.aborted) void this.record(receipt, 'visible', visibleMilliseconds);
    };
  }

  async record(receipt: string, kind: ReceiptKind, visibleMilliseconds?: number): Promise<boolean> {
    if (!receipt || (kind !== 'visible' && kind !== 'selected')) return false;
    const { signal } = this.lifetime;
    try {
      if (!this.queue) {
        const { adapter } = await this.session.ready();
        if (signal.aborted || !hasInteractions(adapter)) return false;
        this.queue ??= new InteractionQueue(adapter, () => this.session.key(), signal);
      }
      const kinds = this.seen.get(receipt) ?? new Set<ReceiptKind>();
      if (kinds.has(kind)) return false;
      const queue = this.queue;
      if (!queue.add({ receiptToken: receipt, kind, occurredAt: new Date().toISOString(), visibleMilliseconds })) return false;
      kinds.add(kind);
      this.seen.set(receipt, kinds);
      return kind !== 'visible' || queue.size >= BATCH ? await queue.flush(Date.now()) : true;
    } catch {
      return false;
    }
  }

  /** Drain the current viewer's queue. A reset cancels any outstanding drain. */
  flush(): Promise<boolean> {
    return this.queue?.flush(Date.now()) ?? Promise.resolve(true);
  }

  flushOnUnload(): void {
    this.queue?.flushOnUnload();
  }
}
