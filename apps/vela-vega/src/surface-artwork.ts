import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { findNodeHandle, UIManager, type NativeSyntheticEvent, type View } from 'react-native';

export interface ArtworkRequest {
  key: string;
  uri: string;
  headers?: Record<string, string>;
}

const maxBytes = 2 * 1024 * 1024;

function encodeBytes(bytes: Uint8Array): string {
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(binary);
}

export function sendSurfaceCommand(ref: RefObject<View | null>, command: string, args: string[] = []) {
  const view = findNodeHandle(ref.current);
  if (view != null) UIManager.dispatchViewManagerCommand(view, command, args);
}

/** Native owns request priority and decoded textures. JS supplies the same authenticated
 * network requests used by the skin and only sends back the bounded encoded response. */
export function useSurfaceArtwork(ref: RefObject<View | null>) {
  const active = useRef(new Map<string, AbortController>());
  useEffect(() => {
    const requests = active.current;
    return () => {
      for (const controller of requests.values()) controller.abort();
      requests.clear();
    };
  }, []);
  return useCallback(({ nativeEvent: { key, uri, headers } }: NativeSyntheticEvent<ArtworkRequest>) => {
    const requests = active.current;
    if (requests.has(key)) return;
    const controller = new AbortController();
    requests.set(key, controller);
    const timeout = setTimeout(() => controller.abort(), 8000);
    void (async () => {
      let encoded = '';
      try {
        if (uri.startsWith('data:')) {
          const data = /^data:image\/(?:png|jpe?g|webp);base64,([A-Za-z0-9+/=]+)$/i.exec(uri)?.[1];
          if (data && data.length <= Math.ceil(maxBytes / 3) * 4) encoded = data;
        } else if (/^https?:\/\//i.test(uri)) {
          const response = await fetch(uri, { headers, signal: controller.signal });
          const size = Number(response.headers.get('content-length') ?? 0);
          if (response.ok && size <= maxBytes) {
            const bytes = new Uint8Array(await response.arrayBuffer());
            if (bytes.length <= maxBytes) encoded = encodeBytes(bytes);
          }
        }
      } catch {
        // An unavailable poster keeps its prepared artwork placeholder.
      } finally {
        clearTimeout(timeout);
        if (requests.get(key) !== controller) return;
        requests.delete(key);
        sendSurfaceCommand(ref, 'artwork', [key, encoded]);
      }
    })();
  }, [ref]);
}
