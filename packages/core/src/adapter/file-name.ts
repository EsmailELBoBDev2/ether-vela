// The media server can run on either OS. Keep its directories and remote URLs out of playback plans.
export function mediaBasename(path: unknown): string | undefined {
  if (typeof path !== 'string' || /^[a-z][a-z\d+.-]*:\/\//i.test(path.trim())) return undefined;
  return path.trim().split(/[/\\]/).pop()?.replace(/^[a-z]:/i, '').trim() || undefined;
}
