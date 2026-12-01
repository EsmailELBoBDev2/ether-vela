import { currentSearchTrace, markSearchTiming, searchProfileEnabled } from '@vela/core';
import { useLayoutEffect, useRef } from 'react';
import type { ImageLoadEventData, ImageProgressEventData } from 'expo-image';
import type { LayoutChangeEvent } from 'react-native';
import type { SearchView } from './model';

const logged = new Map<string, Set<number>>();

function report(timing: NonNullable<SearchView['timing']>, event: string, fields?: Record<string, boolean>) {
  let seen = logged.get(event);
  if (!seen) logged.set(event, seen = new Set());
  if (seen.has(timing.startedAt)) return;
  seen.add(timing.startedAt);
  if (seen.size > 128) seen.delete(seen.values().next().value!);
  markSearchTiming(timing.startedAt, timing.generation, event, fields);
}

/** A frame after commit allows the terminal list or empty state to be presented. */
export function markSearchRenderEvent(event: string, fields?: Record<string, number | string | boolean>) {
  if (!searchProfileEnabled) return;
  const trace = currentSearchTrace();
  if (trace) markSearchTiming(trace.startedAt, trace.generation, event, fields);
}

let committedNodes: Record<string, number> | undefined;

function useProfiledSearchRenderCommit(kind: string, card: boolean) {
  useLayoutEffect(() => {
    if (!currentSearchTrace()) return;
    if (!committedNodes) {
      committedNodes = {};
      queueMicrotask(() => {
        const counts = committedNodes;
        committedNodes = undefined;
        markSearchRenderEvent('react-node-commits', counts);
      });
    }
    const label = card ? 'card-' + kind : kind;
    committedNodes[label] = (committedNodes[label] ?? 0) + 1;
  });
}

/** Group the SkinNode layout effects that ran together before the next microtask. */
export const useSearchRenderCommit = searchProfileEnabled ? useProfiledSearchRenderCommit : (_kind: string, _card: boolean) => {};

export function profileSearchImage(src: string) {
  if (!searchProfileEnabled) return undefined;
  const trace = currentSearchTrace();
  if (!trace) return undefined;
  const image = (event: string, fields?: Record<string, number | string>) =>
    markSearchTiming(trace.startedAt, trace.generation, event, fields);
  return {
    onLoadStart: () => image('image-start', { requestedWidth: Number(/[?&](?:w|maxWidth|width)=(\d+)/.exec(src)?.[1] ?? 0) }),
    onProgress: ({ loaded, total }: ImageProgressEventData) => {
      if (total > 0 && loaded >= total) image('image-bytes-ready', { bytes: total });
    },
    onLoad: ({ source, cacheType }: ImageLoadEventData) =>
      image('image-loaded', { width: source.width, height: source.height, cache: cacheType }),
    onDisplay: () => image('image-displayed'),
  };
}

export function useSearchPaint(search: SearchView | undefined, event: 'settled' | 'first-card'): void {
  const { startedAt, generation, settled } = search?.timing ?? {};
  const ready = event === 'first-card' || settled;
  const empty = !search?.titles.items.length && !search?.titles.channels.length && !search?.titles.programmes.length
    && !search?.sources?.some(source => source.items.length) && !search?.sections?.some(section => section.results.length);
  useLayoutEffect(() => {
    if (!ready || startedAt === undefined || generation === undefined) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => report({ startedAt, generation, settled: !!settled },
        event === 'first-card' ? 'card-frame' : event, { empty }));
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [event, generation, startedAt, ready, settled, empty]);
}

/** Native and web layout callbacks share the same marker. A retained card already has a layout. */
export function useSearchCardLayout(search: SearchView | undefined, id: string | undefined) {
  const laidOut = useRef<string | undefined>(undefined);
  const timing = search?.timing;
  useLayoutEffect(() => {
    if (timing && id && laidOut.current === id) report(timing, 'first-layout', { retained: true });
  }, [timing, id]);
  if (!timing || !id) return undefined;
  return ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (layout.width <= 0 || layout.height <= 0) return;
    laidOut.current = id;
    report(timing, 'first-layout', { retained: false });
  };
}
