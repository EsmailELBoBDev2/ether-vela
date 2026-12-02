// Keep the playlist warm-up within the disc preparation cap, including blocked GETs.
export const discPreparationMs = 180_000;

export function playlistRetryDelay(retryAfter: string | null, attempt: number, now: number): number {
  const value = retryAfter?.trim() ?? '';
  const delay = /^\d+$/.test(value) ? Number(value) * 1000
    : /^[A-Za-z]/.test(value) ? Date.parse(value) - now : NaN;
  return Number.isFinite(delay) ? Math.max(250, delay) : Math.min(1000 * 2 ** attempt, 8000);
}

function hasSegments(body: string): boolean {
  const lines = body.trim().split(/\r?\n/).map(line => line.trim());
  if (lines[0] !== '#EXTM3U') return false;
  const segment = lines.findIndex(line => line.startsWith('#EXTINF:'));
  return segment >= 0 && lines.slice(segment + 1).some(line => line !== '' && !line.startsWith('#'));
}

export async function preflightDiscStream(url: string, signal: AbortSignal, request: (url: string, init: RequestInit) => Promise<Response> = fetch): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    // The media grant is in the URL. Revalidate even when the same live URL was just opened.
    const response = await request(url, { signal, headers: { 'Cache-Control': 'no-cache' } });
    if (response.status === 200) {
      if (hasSegments(await response.text())) return;
    } else if (![425, 429, 503].includes(response.status)) {
      throw new Error(`Disc stream playlist returned HTTP ${response.status}`);
    }
    const delay = playlistRetryDelay(response.headers.get('Retry-After'), attempt, Date.now());
    // No timer needs to outlive the caller's deadline, even for an oversized Retry-After.
    await waitForPlaylist(Math.min(delay, discPreparationMs), signal);
  }
}

function waitForPlaylist(delay: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, delay);
    signal.addEventListener('abort', abort, { once: true });
  });
}
