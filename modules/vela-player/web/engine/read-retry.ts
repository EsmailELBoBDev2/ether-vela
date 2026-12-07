// Same policy as Android MediaFailure.kt and iOS ScopedMediaHTTP.swift.
const READ_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 15000, 15000];
const READ_BUDGET_MS = 60000;

export function transientMediaHttpStatus(status: number): boolean {
  return status === 408 || status === 429 || (status >= 500 && status <= 599);
}

export function mediaRetryAfter(value: string | null, now = Date.now()): number | undefined {
  const raw = value?.trim();
  if (!raw) return undefined;
  if (/^\d+$/.test(raw)) return Number(raw) * 1000;
  // Date.parse also accepts plain numbers and other non-HTTP date strings.
  if (!/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), /i.test(raw)) return undefined;
  const date = Date.parse(raw);
  return Number.isFinite(date) ? Math.max(0, date - now) : undefined;
}

export class MediaReadError extends TypeError {
  readonly kind = 'network';
}

export function isMediaReadError(error: unknown): boolean {
  for (let depth = 0; error instanceof Error && depth < 8; depth++, error = error.cause) {
    if (error instanceof MediaReadError || (error instanceof DOMException && error.name === 'TimeoutError'))
      return true;
  }
  return false;
}

export class MediaHttpError extends Error {
  constructor(readonly httpStatus: number, readonly retryAfterMs?: number, reason?: string) {
    super(reason ? `HTTP ${httpStatus}: ${reason}` : `Media HTTP ${httpStatus}`);
  }

  static from(response: Response, reason?: string) {
    return new MediaHttpError(response.status, mediaRetryAfter(response.headers.get('Retry-After')), reason);
  }
}

/** Parsers may attach the original transport error as their cause. */
export function mediaHttpError(error: unknown): MediaHttpError | undefined {
  for (let depth = 0; error instanceof Error && depth < 8; depth++, error = error.cause) {
    if (error instanceof MediaHttpError) return error;
  }
  return undefined;
}

/** A single interruption has a wall-clock budget, including time spent opening. */
export class ReadRetryBudget {
  private started: number | undefined;
  private attempt = 0;
  private progressingSince: number | undefined;
  progress(now: number) {
    this.progressingSince ??= now;
    if (now - this.progressingSince >= 10000) { this.started = undefined; this.attempt = 0; }
  }
  constructor(readonly key: string, private readonly live = false) {}
  next(now: number, retryAfterMs = 0): number | null {
    this.progressingSince = undefined;
    this.started ??= now;
    const attempt = this.attempt++;
    const delay = this.live ? (attempt === 0 ? 1000 : 2000) : READ_DELAYS_MS[attempt];
    if (delay === undefined) return null;
    const wait = Math.max(delay, retryAfterMs);
    return wait <= READ_BUDGET_MS - (now - this.started) ? wait : null;
  }
}
export function transientReadFailure(message: string, kind?: string): boolean {
  if (/\b(?:401|403)\b|unauthori[sz]ed|forbidden|unsupported|decode(?!mux)|codec/i.test(message)) return false;
  const status = /\bHTTP\s+(\d{3})\b/i.exec(message);
  if (status) return transientMediaHttpStatus(Number(status[1]));
  return kind === 'network' || /MEDIA_ERR_NETWORK|PIPELINE_ERROR_READ|data[ -]source error|stalled|failed to fetch|network|timed? ?out|connection reset/i.test(message);
}
