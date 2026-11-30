import { useLayoutEffect } from 'react';
import type { SearchView } from './model';

const logged = { 'first-card': new Set<number>(), settled: new Set<number>() };

/** The second frame follows the first opportunity to paint the committed result. */
export function useSearchPaint(search: SearchView | undefined, event: keyof typeof logged): void {
  const { startedAt, generation, settled } = search?.timing ?? {};
  const ready = event === 'first-card' || settled;
  useLayoutEffect(() => {
    if (!__DEV__ || !ready || startedAt === undefined || logged[event].has(startedAt)) return;
    let second = 0;
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        const seen = logged[event];
        if (seen.has(startedAt)) return;
        seen.add(startedAt);
        if (seen.size > 64) seen.delete(seen.values().next().value!);
        console.info('[search timing]', { event, generation, ms: Math.round(performance.now() - startedAt) });
      });
    });
    return () => {
      cancelAnimationFrame(first);
      cancelAnimationFrame(second);
    };
  }, [event, generation, startedAt, ready]);
}
