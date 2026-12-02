import { useCallback, useSyncExternalStore } from 'react';

interface RowFocus {
  channel: string;
  programme: string;
  minute: number;
}

export function guideRowFocus(initial: RowFocus, initialOffset = 0) {
  let current = initial;
  let offset = initialOffset;
  const viewport = new Set<() => void>();
  const listeners = new Map<string, Set<() => void>>();
  const observers = new Set<() => void>();
  const notifyViewport = (next: number) => {
    if (offset === next) return;
    offset = next;
    viewport.forEach(listener => listener());
  };
  return {
    offset: () => offset,
    watchOffset(listener: () => void) {
      viewport.add(listener);
      return () => { viewport.delete(listener); };
    },
    setOffset: notifyViewport,
    current: () => current,
    read: (channel: string) => current.channel === channel ? current : undefined,
    subscribe(channel: string, listener: () => void) {
      const group = listeners.get(channel) ?? new Set();
      listeners.set(channel, group);
      group.add(listener);
      return () => {
        group.delete(listener);
        if (!group.size) listeners.delete(channel);
      };
    },
    observe(listener: () => void) {
      observers.add(listener);
      return () => { observers.delete(listener); };
    },
    set(next: RowFocus, nextOffset = offset) {
      const old = current;
      const changed = old.channel !== next.channel || old.programme !== next.programme || old.minute !== next.minute;
      if (changed) current = next;
      notifyViewport(nextOffset);
      if (!changed) return;
      listeners.get(old.channel)?.forEach(listener => listener());
      if (next.channel !== old.channel) listeners.get(next.channel)?.forEach(listener => listener());
      observers.forEach(listener => listener());
    },
  };
}

export type GuideRowFocus = ReturnType<typeof guideRowFocus>;

const unsubscribe = () => {};

export function useGuideRowFocus(focus: GuideRowFocus | undefined, channel: string) {
  const subscribe = useCallback((listener: () => void) => focus?.subscribe(channel, listener) ?? unsubscribe, [focus, channel]);
  const read = useCallback(() => focus?.read(channel), [focus, channel]);
  return useSyncExternalStore(subscribe, read, read);
}
