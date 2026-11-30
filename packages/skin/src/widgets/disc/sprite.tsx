// Pixel-exact sprite atlas frame renderer and background atlas preloader for MenuScene.
import type { MenuScene, Sprite } from '@vela/core';
import { Image, type ImageLoadEventData, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { ensureDiscScalingStyles, getAtlasSize, setAtlasSize, subscribeAtlasSize } from './atlas';
import { collectAtlasUrls, nextFrameDelayMs, spriteFrame } from './clock';
import { spriteCropRect, type AtlasSize, type DiscBox, type DiscScalingMode } from './layout';

export type DiscAssetResolver = (url: string) => ImageSource | number | string | undefined;

export function resolveImageSource(url: string, resolveAsset?: DiscAssetResolver): ImageSource | number {
  const resolved = resolveAsset?.(url);
  if (typeof resolved === 'number') return resolved;
  if (typeof resolved === 'string') return { uri: resolved };
  if (resolved) return resolved;
  return { uri: url };
}

export function useAtlasSize(url: string | undefined): AtlasSize | undefined {
  return useSyncExternalStore(
    subscribeAtlasSize,
    () => (url ? getAtlasSize(url) : undefined),
    () => (url ? getAtlasSize(url) : undefined),
  );
}

/** Advance a sprite along its authored frame clock with exact per-frame timeouts (zero timers for stills). */
export function useSpriteFrame(sprite: Sprite | undefined, resetKey: string | number) {
  const startedAt = useRef<number>(Date.now());
  const [elapsedMs, setElapsedMs] = useState(0);

  useEffect(() => {
    startedAt.current = Date.now();
    setElapsedMs(0);
  }, [sprite, resetKey]);

  const frame = sprite ? spriteFrame(sprite, elapsedMs) : undefined;

  useEffect(() => {
    if (!sprite || sprite.frames.length <= 1) return;
    const delay = nextFrameDelayMs(sprite, elapsedMs);
    if (delay === null) return;
    const waitMs = Math.max(16, Math.ceil(delay));
    const timer = setTimeout(() => {
      setElapsedMs(Date.now() - startedAt.current);
    }, waitMs);
    return () => clearTimeout(timer);
  }, [sprite, elapsedMs, resetKey]);

  return frame;
}

interface DiscSpriteProps {
  sprite: Sprite;
  box: Pick<DiscBox, 'width' | 'height'>;
  scaling: DiscScalingMode;
  resetKey: string | number;
  resolveAsset?: DiscAssetResolver;
  testID?: string;
}

/** Render one Sprite cropped pixel-exact to its active frame rect inside the parent's box. */
export function DiscSprite({ sprite, box, scaling, resetKey, resolveAsset, testID }: DiscSpriteProps) {
  useEffect(() => {
    ensureDiscScalingStyles();
  }, []);

  const frame = useSpriteFrame(sprite, resetKey);
  const atlasSize = useAtlasSize(sprite.atlas);
  const source = useMemo(() => resolveImageSource(sprite.atlas, resolveAsset), [sprite.atlas, resolveAsset]);

  const handleLoad = useCallback(
    (event: ImageLoadEventData) => {
      const width = event.source?.width ?? 0;
      const height = event.source?.height ?? 0;
      if (width > 0 && height > 0) setAtlasSize(sprite.atlas, { width, height });
    },
    [sprite.atlas],
  );

  if (!frame || box.width <= 0 || box.height <= 0) return null;

  const crop = atlasSize ? spriteCropRect(box, frame.rect, atlasSize) : null;

  return (
    <View
      testID={testID}
      pointerEvents="none"
      {...({ dataSet: { discScaling: scaling } } as object)}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        width: box.width,
        height: box.height,
        overflow: 'hidden',
      }}
    >
      <Image
        source={source}
        contentFit="fill"
        cachePolicy="memory-disk"
        allowDownscaling={false}
        decodeFormat="argb"
        transition={0}
        priority="high"
        loading="eager"
        onLoad={handleLoad}
        style={
          crop
            ? {
                position: 'absolute',
                left: crop.left,
                top: crop.top,
                width: crop.width,
                height: crop.height,
              }
            : {
                position: 'absolute',
                left: 0,
                top: 0,
                width: Math.max(1, box.width),
                height: Math.max(1, box.height),
                opacity: 0,
              }
        }
      />
    </View>
  );
}

/** Preload and measure every unique atlas PNG in the scene so state swaps (selected/activated) are 0 ms. */
export function AtlasPreloader({
  scene,
  resolveAsset,
}: {
  scene: Pick<MenuScene, 'layers' | 'buttons'>;
  resolveAsset?: DiscAssetResolver;
}) {
  const urls = useMemo(() => collectAtlasUrls(scene), [scene]);
  if (urls.length === 0) return null;
  return (
    <View
      pointerEvents="none"
      accessible={false}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={{ position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0, overflow: 'hidden' }}
    >
      {urls.map(url => (
        <AtlasProbe key={url} url={url} resolveAsset={resolveAsset} />
      ))}
    </View>
  );
}

function AtlasProbe({ url, resolveAsset }: { url: string; resolveAsset?: DiscAssetResolver }) {
  const known = useAtlasSize(url);
  const source = useMemo(() => resolveImageSource(url, resolveAsset), [url, resolveAsset]);
  const handleLoad = useCallback(
    (event: ImageLoadEventData) => {
      const width = event.source?.width ?? 0;
      const height = event.source?.height ?? 0;
      if (width > 0 && height > 0) setAtlasSize(url, { width, height });
    },
    [url],
  );
  if (known) return null;
  return (
    <Image
      source={source}
      contentFit="fill"
      cachePolicy="memory-disk"
      allowDownscaling={false}
      decodeFormat="argb"
      transition={0}
      priority="high"
      loading="eager"
      onLoad={handleLoad}
      style={{ width: 1, height: 1 }}
    />
  );
}
