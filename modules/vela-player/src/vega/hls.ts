import { MediaSource, type SourceBuffer, type VideoPlayer } from '@amazon-devices/react-native-w3cmedia';
import { defaultHlsVariant, parsePlaylist } from '../../web/engine/hls';
import { mediaURL, resolvePlaylistReference } from './media-access';

function waitFor(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  event: string, signal: AbortSignal, start: () => void,
) {
  return new Promise<void>((resolve, reject) => {
    function cleanup() {
      clearTimeout(timeout);
      signal.removeEventListener('abort', failed);
      target.removeEventListener(event, done);
      target.removeEventListener('error', failed);
    }
    function done() { cleanup(); resolve(); }
    function failed() { cleanup(); reject(new Error('Vega media buffer did not complete')); }
    const timeout = setTimeout(failed, 10_000);
    if (signal.aborted) { failed(); return; }
    signal.addEventListener('abort', failed);
    target.addEventListener(event, done);
    target.addEventListener('error', failed);
    try { start(); } catch { failed(); }
  });
}

async function request(url: string, signal: AbortSignal) {
  const response = await fetch(await mediaURL(url), { signal, redirect: 'error' });
  if (!response.ok) throw new Error('Vega could not load a media segment');
  return response;
}

async function append(buffer: SourceBuffer, url: string, signal: AbortSignal) {
  const data = await (await request(url, signal)).arrayBuffer();
  await waitFor(buffer, 'updateend', signal, () => buffer.appendBuffer(data));
}

// The spike supports a single muxed fMP4 rendition. Ether's single-variant playback plan owns
// selection. Multi-rendition audio, timeshift, ABR and arbitrary seeks need a full MSE controller.
export async function playHls(
  player: VideoPlayer, playlistUrl: string, mime: string, signal: AbortSignal,
) {
  const master = await (await request(playlistUrl, signal)).text();
  const variant = defaultHlsVariant(master, playlistUrl, resolvePlaylistReference);
  const playlist = parsePlaylist(variant ? await (await request(variant, signal)).text() : master, variant ?? playlistUrl, resolvePlaylistReference);
  const source = new MediaSource();
  await waitFor(source, 'sourceopen', signal, () => { player.srcObject = source.getHandle(); });
  const codecs = /codecs="([^"]+)"/i.exec(mime)?.[1] ?? /CODECS="([^"]+)"/.exec(master)?.[1];
  const buffer = source.addSourceBuffer(codecs ? `video/mp4; codecs="${codecs}"` : 'video/mp4');
  let initialization = '';
  let playing: Promise<void> | undefined;
  for (const segment of playlist.segments) {
    if (signal.aborted) return;
    if (segment.gap || segment.discontinuity) throw new Error('Vega spike requires continuous fMP4');
    if (initialization !== segment.init) {
      await append(buffer, segment.init, signal);
      initialization = segment.init;
    }
    while (!signal.aborted && segment.start > player.currentTime + 30) {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    if (signal.aborted) return;
    const trimBefore = player.currentTime - 20;
    if (buffer.buffered.length && trimBefore > buffer.buffered.start(0) + 10) {
      await waitFor(buffer, 'updateend', signal, () => buffer.remove(0, trimBefore));
    }
    await append(buffer, segment.url, signal);
    if (!playing) {
      playing = player.play();
      // Playback can need more than one segment before play() resolves.
      void playing.catch(() => {});
    }
  }
  if (!signal.aborted && playlist.ended) source.endOfStream();
  await playing;
}
