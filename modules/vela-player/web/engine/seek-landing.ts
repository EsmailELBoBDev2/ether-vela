/** A seek can snap or clamp. Give the new clock time to settle before accepting it. */
export const seekLandingSettleMs = 750;

export class SeekLanding {
  private readySince?: number;

  reset() {
    this.readySince = undefined;
  }

  sample(position: number, target: number, ready: boolean, now = performance.now()) {
    if (!ready || !Number.isFinite(position)) {
      this.reset();
      return false;
    }
    this.readySince ??= now;
    return Math.abs(position - target) < 1 || now - this.readySince >= seekLandingSettleMs;
  }
}
