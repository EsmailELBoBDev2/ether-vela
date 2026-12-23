// Choosing Live TV inside the app (the menu, a home tile, a Live library): the guide, or the
// last-watched channel full screen when this device's saved choice says so. The startup choice
// (open-on-launch.tsx) is separate. Hosts only supply the controller; this path is shared.
import { useMemo, useState } from 'react';
import { readLiveTvEntry, saveLiveTvEntry, type LiveTvEntry } from '@vela/core';
import type { LiveController } from '@vela/skin/src/widgets/guide';
import { preferences } from './data/preferences';
import { router } from './router';
import { switchSection } from './section-route';

export function useLiveTvEntry() {
  const [value, setValue] = useState(() => readLiveTvEntry(preferences));
  return useMemo(() => ({
    value,
    set(next: LiveTvEntry) {
      saveLiveTvEntry(preferences, next);
      setValue(next);
    },
  }), [value]);
}

/**
 * Open Live TV from an in-app entry that today opens the plain guide. The current screen stays
 * on show while the channel is decided (within the core bound); then the channel opens full
 * screen through the controller, so a preview session hands over instead of tuning twice.
 * The guide is pushed underneath it, so Back/Menu from the channel shows the guide and Back
 * from there behaves as it does today. Without a usable channel the guide opens as today.
 * Entries that name a target never come through here.
 */
export function openLiveTv(live: LiveController | null, entry: LiveTvEntry): void {
  const guide = () => switchSection(options => router.push('/live', options));
  if (!live || entry !== 'last-channel') { guide(); return; }
  void live.liveTvDestination(entry).then(destination => {
    if (destination.kind !== 'channel') { guide(); return; }
    guide();
    live.watch(destination.id);
  }, guide);
}
