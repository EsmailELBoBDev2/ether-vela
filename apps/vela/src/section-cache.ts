const HOME = 'home:home';

export function recentSectionLimit({ lowRam, totalMemoryMiB }: { lowRam?: boolean; totalMemoryMiB?: number }): number {
  // Keep only transition participants on devices with up to 3 GiB, or without memory facts.
  return !lowRam && totalMemoryMiB !== undefined && Number.isFinite(totalMemoryMiB) && totalMemoryMiB > 3072 ? 1 : 0;
}

/** Map order is least to most recently visited. Record the current visit before evicting. */
export function trimSectionCache<T>(cache: Map<string, T>, current: string, outgoing: string | undefined, recentLimit: number): void {
  if (cache.has(current)) {
    const scene = cache.get(current)!;
    cache.delete(current);
    cache.set(current, scene);
  }
  const recent = [...cache.keys()].filter(key => key !== HOME && key !== current && key !== outgoing);
  for (const key of recent.slice(0, Math.max(0, recent.length - recentLimit))) cache.delete(key);
}
