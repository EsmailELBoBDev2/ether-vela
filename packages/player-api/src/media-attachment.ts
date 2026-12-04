/** The media and clock a decoder has attached, independent of broker generations. */
export function mediaAttachmentKey(path: { url?: string; timelineOriginSeconds?: number } | undefined): string | undefined {
  return path?.url ? JSON.stringify([path.url, path.timelineOriginSeconds ?? 0]) : undefined;
}

/** The earliest valid EOF on a known duration, allowing for container clock rounding. */
export function earliestMediaEnd(duration: number | null | undefined): number | undefined {
  return typeof duration === 'number' && Number.isFinite(duration) && duration > 2 ? duration - 2 : undefined;
}
