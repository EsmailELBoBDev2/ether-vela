import type { DiagnosticCategory, DiagnosticReceipt } from '../wire';
import { VelaError } from '../adapter/errors';
import { hasClientDiagnostics } from '../adapter/capabilities';
import { serverWait } from '../adapter/ether/transport';
import { DEFAULT_DIAGNOSTICS_MAX_BYTES, DiagnosticRing, diagnosticBytes, diagnosticOffer, fitDiagnosticReport, type DiagnosticHostFacts } from '../diagnostics';
import type { Session } from './session';

export class Diagnostics {
  readonly ring = new DiagnosticRing();
  private readonly cooldowns = new Map<string, number>();
  private sending = false;

  constructor(private readonly session: Session) {
    session.onReset(() => this.ring.clear());
    session.onForget(id => { this.cooldowns.delete(id); });
  }

  retryAt(serverId: string): number {
    return this.cooldowns.get(serverId) ?? 0;
  }

  async send(serverId: string, hostFacts: () => Promise<DiagnosticHostFacts>, skin: string, category: DiagnosticCategory, note: string): Promise<DiagnosticReceipt> {
    if (this.sending) throw new Error('Diagnostics are already sending');
    this.sending = true;
    try {
      const epoch = this.session.epoch;
      const { adapter, record } = await this.session.ready();
      const offer = diagnosticOffer(record.kind, this.session.features?.clientDiagnostics);
      if (!hasClientDiagnostics(adapter) || !offer || record.id !== serverId || epoch !== this.session.epoch) throw new Error('Diagnostics are unavailable');
      if (Date.now() < this.retryAt(record.id)) throw new Error('Diagnostics cooldown');
      const facts = await hostFacts();
      if (epoch !== this.session.epoch) throw new Error('Viewer changed');
      const maxBytes = offer.maxBytes ?? DEFAULT_DIAGNOSTICS_MAX_BYTES;
      const report = fitDiagnosticReport(this.ring.report(facts, skin, category, note), maxBytes);
      const interval = (offer.minIntervalSeconds ?? 0) * 1000;
      try {
        let receipt: DiagnosticReceipt;
        try {
          receipt = await adapter.sendDiagnostics(report);
        } catch (error) {
          if (!(error instanceof VelaError) || error.status !== 413 || epoch !== this.session.epoch) throw error;
          const bytes = diagnosticBytes(report);
          // Reduce the budget substantially, but still attempt a retry if one deletion is enough
          // to exceed what a half-sized budget can retain.
          let smaller;
          try {
            smaller = fitDiagnosticReport(report, Math.floor(bytes / 2));
          } catch {
            smaller = fitDiagnosticReport(report, bytes - 1);
          }
          receipt = await adapter.sendDiagnostics(smaller);
        }
        if (interval > 0) this.cooldowns.set(record.id, Date.now() + interval);
        return receipt;
      } catch (error) {
        if (error instanceof VelaError && error.status === 429) {
          const now = Date.now();
          const header = error.retryAfter;
          const seconds = header?.trim() ? Number(header) : NaN;
          const headerDelay = Number.isFinite(seconds) ? seconds * 1000
            : header ? Date.parse(header) - now : NaN;
          const statedDelay = serverWait(error);
          const wait = Number.isFinite(headerDelay) ? Math.max(headerDelay, statedDelay)
            : statedDelay || interval || 60_000;
          this.cooldowns.set(record.id, now + wait);
        }
        throw error;
      }
    } finally {
      this.sending = false;
    }
  }
}
