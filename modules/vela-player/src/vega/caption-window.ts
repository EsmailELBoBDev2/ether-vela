import { parseTextSubtitles, SubtitleCueIndex } from '../../web/engine/universal/subtitles/text';
import { mediaReference, mediaRequest } from './media-access';

/** Window cursors and cue timestamps are both on the title timeline. */
export async function readCaptionWindow(url: string, fromSeconds: number | null, signal: AbortSignal) {
  const target = mediaReference(url);
  if (fromSeconds !== null) {
    target.searchParams.set('ether_window', '1');
    target.searchParams.set('from_ms', String(Math.round(fromSeconds * 1000)));
  }
  const response = await mediaRequest(target.href, { signal });
  if (response.status === 503) return null;
  if (!response.ok) throw new Error('Subtitle request failed');
  const document = await response.text();
  if (signal.aborted) return null;
  if (document.length > 8 * 1024 * 1024) throw new Error('Subtitle document exceeds size bound');
  return {
    index: new SubtitleCueIndex(parseTextSubtitles(document, 'webvtt')),
    complete: fromSeconds === null || /^(1|true)$/.test(response.headers.get('X-Ether-Subtitle-Complete') ?? ''),
  };
}
