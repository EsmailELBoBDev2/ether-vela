// The side clip on the web: the copy the server downloaded once into its clip cache (the same yt-dlp
// fetch and cache code as trailers), played muted and on repeat in a <video>. The bytes are kept for
// this tab, so going from title to title does not fetch them again. While the server is still
// downloading the clip nothing shows; when the server cannot fetch clips, YouTube's player stands in.
import { EMBED_LISTENING, sideClipEmbedUrl, sideClipHeight, sideClipLayout, type SideClipSettings } from '@vela/core';
import { VelaEmbedView } from '@vela/player';
import { createElement, useEffect, useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { sideClipIdOf } from './side-clip-id';
import { useVela } from './vela';

type Source = { kind: 'file'; url: string } | { kind: 'embed' } | { kind: 'waiting' };
const files = new Map<string, Promise<string | null>>();
const PREPARING_RETRY_MS = 3000;
const PREPARING_LIMIT_MS = 3 * 60_000;

function cachedFile(id: string, height: number, fetchClip: (id: string, height: number, signal?: AbortSignal) => Promise<{ bytes: Uint8Array; mimeType: string } | 'preparing' | null>): Promise<string | null> {
  const key = `${id}@${height}`;
  let file = files.get(key);
  if (!file) {
    file = (async () => {
      const until = Date.now() + PREPARING_LIMIT_MS;
      for (;;) {
        const result = await fetchClip(id, height);
        if (result === null) return null;
        if (result !== 'preparing') return URL.createObjectURL(new Blob([result.bytes as BlobPart], { type: result.mimeType }));
        if (Date.now() > until) return null;
        await new Promise(resolve => setTimeout(resolve, PREPARING_RETRY_MS));
      }
    })().catch(() => null);
    file.then(url => { if (!url) files.delete(key); });
    files.set(key, file);
  }
  return file;
}

/** Room left for the player's title (top) and controls (bottom), so a corner clip never covers them. */
const PLAYER_STRIPS = { top: 88, bottom: 132 };

export function SideClipStage({ settings, children }: { settings: SideClipSettings | null; children: ReactNode }) {
  const { store } = useVela();
  const [area, setArea] = useState({ width: 0, height: 0 });
  const [aspect, setAspect] = useState(16 / 9);
  const [source, setSource] = useState<Source>({ kind: 'waiting' });
  const id = settings ? sideClipIdOf(settings) : null;
  const height = settings ? sideClipHeight(settings.quality) : 0;
  useEffect(() => {
    if (!id) return;
    let current = true;
    setSource({ kind: 'waiting' });
    void cachedFile(id, height, (clip, tall, signal) => store.playback.sideClip(clip, tall, signal)).then(url => {
      if (current) setSource(url ? { kind: 'file', url } : { kind: 'embed' });
    });
    return () => { current = false; };
  }, [id, height, store]);
  const embedUrl = useMemo(() => id ? sideClipEmbedUrl(id, window.location.origin) : '', [id]);
  const layout = settings && id ? sideClipLayout(settings, area.width, area.height, 16, aspect, PLAYER_STRIPS) : null;
  const onLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setArea(current => current.width === width && current.height === height ? current : { width, height });
  };
  const clip = !layout || source.kind === 'waiting' ? null : source.kind === 'file'
    ? createElement('video', {
      src: source.url, autoPlay: true, muted: true, loop: true, playsInline: true, disablePictureInPicture: true, 'aria-label': 'Brain rot clip',
      'data-testid': 'side-clip',
      onLoadedMetadata: (event: { currentTarget: HTMLVideoElement }) => {
        const { videoWidth, videoHeight } = event.currentTarget;
        if (videoWidth > 0 && videoHeight > 0) setAspect(videoWidth / videoHeight);
      },
      style: { width: '100%', height: '100%', objectFit: 'cover', display: 'block', background: '#000' },
    })
    : <VelaEmbedView playerUrl={embedUrl} handshake={EMBED_LISTENING} page="" pageOrigin=""
      onMessage={() => {}} onFailure={() => setSource({ kind: 'waiting' })} accessibilityLabel="Brain rot clip" testID="side-clip" style={StyleSheet.absoluteFill} />;
  return (
    <View style={StyleSheet.absoluteFill} onLayout={onLayout} pointerEvents="box-none">
      <View style={layout ? { position: 'absolute', ...layout.main } : StyleSheet.absoluteFill} pointerEvents="box-none">{children}</View>
      {layout && clip ? (
        <View pointerEvents="none" style={{ position: 'absolute', ...layout.clip, overflow: 'hidden', backgroundColor: '#000', borderRadius: settings!.mode === 'corner' ? 10 : 0 }}>
          {clip}
        </View>
      ) : null}
    </View>
  );
}
