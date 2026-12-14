import type { Interaction, InteractionsRequest } from '../wire';
import type { Interactions } from '../adapter/capabilities';
import { randomId } from '../protocol/id';
import { VelaError } from '../adapter/errors';

/** Only enqueue events supplied by the UI. A failed batch remains queued for retry. */
export class InteractionQueue {
  private pending: Interaction[] = [];
  private batches: InteractionsRequest[] = [];
  private sending?: Promise<boolean>;
  private attempts = 0;
  private retryAt = 0;
  private stopped = false;
  constructor(
    private readonly adapter: Interactions,
    private readonly key: () => string,
    private readonly signal: AbortSignal,
    private readonly limit = 256,
  ) {}
  get size(): number { return this.pending.length + this.batches.reduce((size, batch) => size + batch.interactions.length, 0); }
  add(interaction: Interaction): boolean {
    if (this.stopped || this.signal.aborted) return false;
    if (this.size >= this.limit) return false;
    this.pending.push({ ...interaction });
    return true;
  }
  private newBatch(interactions: Interaction[]): InteractionsRequest {
    const body = JSON.stringify(interactions);
    // Keep deterministic drives from reusing a batch key after a restart.
    let a = 2166136261, b = 2246822519;
    for (let i = 0; i < body.length; i++) {
      const code = body.charCodeAt(i);
      a = Math.imul(a ^ code, 16777619);
      b = Math.imul(b ^ code, 3266489917);
    }
    return { idempotencyKey: `${this.key()}-${randomId()}-${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`, interactions };
  }

  flush(at: number): Promise<boolean> {
    if (this.sending) return this.sending;
    if (this.stopped || this.signal.aborted || !Number.isFinite(at) || at < this.retryAt) return Promise.resolve(false);
    if (!this.size) return Promise.resolve(true);
    // Install the shared flight before starting, then clear it inside the drain
    // so a new caller never joins a promise whose final batch was already chosen.
    this.sending = Promise.resolve().then(() => this.drain(at));
    return this.sending;
  }

  private async drain(at: number): Promise<boolean> {
    let accepted = true;
    try {
      while (this.size && !this.signal.aborted) {
        if (!this.batches.length) this.batches.push(this.newBatch(this.pending.splice(0, 16)));
        const batch = this.batches[0]!;
        try {
          await this.adapter.sendInteractions(batch, { signal: this.signal });
          this.batches.shift();
        } catch (error) {
          if (this.signal.aborted || !(error instanceof VelaError && error.detail.code === 'invalid_receipt')) throw error;
          // Ether stops at the first invalid receipt. Isolate it so an expired or
          // unsupported impression cannot strand the valid receipts behind it.
          const events = batch.interactions;
          if (events.length === 1) {
            this.batches.shift();
            accepted = false;
          } else {
            const middle = Math.floor(events.length / 2);
            this.batches.splice(0, 1, this.newBatch(events.slice(0, middle)), this.newBatch(events.slice(middle)));
          }
        }
        this.attempts = 0;
        this.retryAt = 0;
      }
      return accepted && !this.signal.aborted;
    } catch (error) {
      if (this.signal.aborted) return false;
      this.attempts++;
      const policy = error instanceof VelaError ? error.detail?.retry : undefined;
      const limit = policy?.maxAttempts !== undefined && Number.isFinite(policy.maxAttempts) ? Math.max(1, Math.min(3, Math.floor(policy.maxAttempts))) : 3;
      if ((policy && !policy.allowed) || this.attempts >= limit) { this.stopped = true; return false; }
      let wait = policy?.afterSeconds !== undefined && Number.isFinite(policy.afterSeconds) ? Math.max(0, policy.afterSeconds * 1000) : 5000;
      if (error instanceof VelaError && error.retryAfter) {
        const seconds = Number(error.retryAfter);
        const date = Date.parse(error.retryAfter);
        if (Number.isFinite(seconds)) wait = Math.max(wait, seconds * 1000);
        else if (Number.isFinite(date)) wait = Math.max(wait, date - at);
      }
      this.retryAt = Date.now() + Math.max(1000, wait);
      return false;
    } finally {
      this.sending = undefined;
    }
  }

  /** Dispatch synchronously while the browser can still initiate keepalive fetches. */
  flushOnUnload(): void {
    if (this.stopped || this.signal.aborted) return;
    // Regular sends already use keepalive. A failed batch retains its original key.
    const batches = this.batches.slice(this.sending || Date.now() < this.retryAt ? 1 : 0);
    while (this.pending.length) batches.push(this.newBatch(this.pending.splice(0, 16)));
    for (const batch of batches) {
      void this.adapter.sendInteractions(batch, { signal: this.signal, unloading: true }).catch(() => {});
    }
  }
}
