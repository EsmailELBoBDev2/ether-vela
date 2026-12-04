export function canPauseInteractiveApp(type: string, close?: boolean): boolean {
  return type === 'pause' || (type === 'suspend' && close === false);
}

export function interactiveMenuAction({
  open, paused, pausing, busy, suspended,
}: {
  open: boolean;
  paused: boolean;
  pausing: boolean;
  busy: boolean;
  suspended: boolean;
}): 'open' | 'close' | 'resume' | 'wait' {
  if (!open) return 'open';
  if (pausing || suspended) return 'wait';
  if (!paused) return 'close';
  return busy ? 'wait' : 'resume';
}
