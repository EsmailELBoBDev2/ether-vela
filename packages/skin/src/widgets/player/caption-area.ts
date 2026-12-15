import { trackCodecFamily } from '@vela/core';
import type { CaptionInsets } from '@vela/player-api';

export interface CaptionRect { left: number; top: number; right: number; bottom: number }

const GAP = 10;

/** The measured bar includes decorative fade padding. Keep only the title row and its clearance. */
export function topCaptionBoundary(barHeight: number, fade: number): number {
  return barHeight > fade ? barHeight - fade + GAP : 0;
}

/** Keep the full line box out of the chrome, including its outline or background. Coordinates
 * are relative to the stage. A narrow side panel leaves a column; a wide panel leaves a band. */
export function captionInsets(
  picture: CaptionRect, visibleVideo: CaptionRect, controlsTop: number, panels: readonly CaptionRect[] = [], castTop = Infinity,
  controlsBottom = -Infinity,
): CaptionInsets {
  const video = { ...visibleVideo, bottom: Math.min(visibleVideo.bottom, Math.min(controlsTop, castTop) - GAP) };
  // The controls may start in the lower half of a tabletop, wholly outside the picture.
  video.bottom = Math.max(video.top + 1, video.bottom);
  video.top = Math.max(video.top, Math.min(video.bottom - 1, controlsBottom));
  for (const panel of panels) {
    if (panel.top >= video.bottom || panel.bottom <= video.top ||
        panel.left >= video.right || panel.right <= video.left) continue;
    const leading = panel.left - GAP - video.left;
    const trailing = video.right - panel.right - GAP;
    const width = video.right - video.left;
    if (leading >= width * 0.45 && leading >= trailing) video.right = panel.left - GAP;
    else if (trailing >= width * 0.45) video.left = panel.right + GAP;
    else if (panel.top - video.top >= video.bottom - panel.bottom) {
      video.bottom = Math.max(video.top + 1, panel.top - GAP);
    } else {
      video.top = Math.min(video.bottom - 1, panel.bottom + GAP);
    }
  }
  return {
    left: Math.max(0, video.left - picture.left),
    right: Math.max(0, picture.right - video.right),
    top: Math.max(0, video.top - picture.top),
    bottom: Math.max(0, picture.bottom - video.bottom),
  };
}

/** Whether the renderers reflow this track into a narrower column. Plain text does; bitmap (PGS, VobSub,
 * DVB) and styled ASS/SSA cues keep their authored x and only move up or down. An unknown track counts as authored. */
export function captionColumns(track: { codec?: string; delivery?: { kind: string; format?: string } } | undefined): boolean {
  const format = track?.delivery?.kind === 'external' ? track.delivery.format : undefined;
  if (format) return format === 'webvtt' || format === 'webvtt-window' || format === 'srt';
  const codec = (track?.codec ?? '').trim().toLowerCase();
  return trackCodecFamily(codec, 'subtitle') === 'text' && !codec.includes('ass') && !codec.includes('ssa');
}

/* Keep dialogue centred whenever a full band fits two lines at 1.25 em
 * plus cue padding. Try a side column only when that band is too short
 * and the cue can use one; otherwise the stats yield. */
export function statsCaptionRoom(picture: CaptionRect, video: CaptionRect, controlsTop: number,
  stats: CaptionRect, controlsBottom: number | undefined, fontSize: number, castTop?: number,
  columns = true): CaptionInsets | null {
  const fits = (room: CaptionInsets) => picture.bottom - picture.top - room.top - room.bottom >= 3 * fontSize;
  const band = { ...stats, left: picture.left, right: picture.right };
  const full = captionInsets(picture, video, controlsTop, [band], castTop, controlsBottom);
  if (fits(full)) return full;
  if (!columns) return null;
  const side = captionInsets(picture, video, controlsTop, [stats], castTop, controlsBottom);
  return fits(side) ? side : null;
}

/** Whether captions placed with the insets the renderer was given stay out of `area` (stage coordinates).
 * Without `columns` the cues keep their authored x, so only clearance above or below counts. */
export function captionsClear(given: CaptionInsets | null, picture: CaptionRect, area: CaptionRect, columns = true): boolean {
  if (!given) return false;
  return (columns && (picture.left + given.left >= area.right - 0.5 || picture.right - given.right <= area.left + 0.5)) ||
    picture.top + given.top >= area.bottom - 0.5 || picture.bottom - given.bottom <= area.top + 0.5;
}

export const CAPTION_MOVE_MS = 520;

export function moveCaptionInsets(from: CaptionInsets, to: CaptionInsets, progress: number, minimumBottom = 0): CaptionInsets {
  const t = 1 - (1 - Math.max(0, Math.min(1, progress))) ** 3;
  return {
    left: from.left + (to.left - from.left) * t,
    right: from.right + (to.right - from.right) * t,
    top: from.top + (to.top - from.top) * t,
    bottom: Math.max(minimumBottom, from.bottom + (to.bottom - from.bottom) * t),
  };
}
