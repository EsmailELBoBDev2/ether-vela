import { Image, type ImageSource } from 'expo-image';
import { useEffect, useRef } from 'react';

const RECENT_REQUESTS = 48;

export function useHomeArtworkPrefetch(paths: readonly string[], resolveImage?: (path: string) => ImageSource | number | undefined) {
  const recent = useRef(new Set<string>());
  const running = useRef<Promise<boolean> | undefined>(undefined);
  // The renderer can recreate row contexts even when the image requests are unchanged.
  const window = JSON.stringify(paths);
  useEffect(() => {
    if (!resolveImage || window === '[]') return;
    let cancelled = false;
    const idle = requestIdleCallback(async () => {
      await running.current;
      for (const path of JSON.parse(window) as string[]) {
        if (cancelled) return;
        const source = resolveImage(path);
        if (!source || typeof source === 'number' || !source.uri || !/^https?:\/\//i.test(source.uri)
          || (source.cacheKey && source.cacheKey !== source.uri) || recent.current.has(source.uri)) continue;
        // Warm the disk cache and keep a single request in flight, including across window changes.
        running.current = Image.prefetch(source.uri, { cachePolicy: 'disk', headers: source.headers }).catch(() => false);
        if (await running.current) {
          recent.current.add(source.uri);
          if (recent.current.size > RECENT_REQUESTS) recent.current.delete(recent.current.values().next().value!);
        }
      }
    });
    return () => {
      cancelled = true;
      cancelIdleCallback(idle);
    };
  }, [window, resolveImage]);
}
