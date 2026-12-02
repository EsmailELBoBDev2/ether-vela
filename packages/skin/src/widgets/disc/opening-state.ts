import type { DiscState } from '@vela/core';

export function openingProgress(state?: Pick<DiscState, 'preparing' | 'progressHint' | 'progress'>) {
  const firstTime = !!state?.preparing && state.progressHint === 'indexing_disc';
  const progress = state?.preparing ? state.progress : undefined;
  return {
    firstTime,
    progress: progress !== undefined && Number.isFinite(progress) ? Math.min(1, Math.max(0, progress)) : undefined,
  };
}

export function openingLayout(width: number, height: number) {
  const short = height < 450;
  return {
    gutter: Math.round(Math.min(128, Math.max(24, width * 0.085))),
    titleSize: Math.round(Math.min(short ? 52 : 104, Math.max(40, width * 0.066))),
    gap: short ? 10 : 18,
    statusSize: short || width < 600 ? 16 : 20,
    paddingY: short ? 16 : 32,
  };
}

export function openingMessage(signedIn: boolean, failed: boolean, firstTime: boolean) {
  if (!signedIn || failed) return 'ui.discMenuCantOpen';
  return firstTime ? 'ui.discIndexing' : 'ui.discOpening';
}
