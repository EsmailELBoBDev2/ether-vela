import { Image } from 'expo-image';
import { useEffect, useState } from 'react';
import type { SkinHost } from './host';
import { homeArtworkQueue, homeWarmArtwork } from './home-heat';

export function HomeWarmup({ host }: { host: SkinHost }) {
  const rows = host.env.home?.rows;
  const resolve = host.image;
  const [queue] = useState(() => homeArtworkQueue(host.tileArtwork?.download ?? (url => Image.prefetch(url, 'disk'))));
  useEffect(() => {
    const urls: string[] = [];
    for (const path of homeWarmArtwork(rows ?? [])) {
      const source = resolve(path);
      if (typeof source === 'object' && source.uri && /^https?:\/\//i.test(source.uri)) urls.push(source.uri);
    }
    queue.update(urls);
    return queue.stop;
  }, [queue, rows, resolve]);
  return null;
}
