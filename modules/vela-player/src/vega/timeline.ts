import type { PlaybackPlan } from '@vela/player-api';

export interface Variant {
  id: number;
  active: boolean;
  bandwidth: number;
  width?: number;
  height?: number;
  videoCodec?: string;
  audioId?: number | null;
}

type Path = PlaybackPlan['paths'][number];

/** The player's media clock is relative to the attached presentation. Ether's
 * clock continues across a replan that starts publishing from a later position. */
export function mediaTime(position: number, origin: number) {
  return Math.max(0, position - origin);
}

export function titleTime(position: number, origin: number) {
  return Math.max(0, position + origin);
}

/** A native seek event can arrive while Vega still exposes the previous clock. */
export function seekLanded(position: number, origin: number, target: number, seeking: boolean) {
  return !seeking && Number.isFinite(position) && Math.abs(position - mediaTime(target, origin)) < 1;
}

/** Shaka's IDs are local to a load. Only associate a variant with an Ether rung
 * when its manifest dimensions and peak bandwidth uniquely identify it. */
export function qualityForVariant(path: Path, variant: Variant) {
  const matches = path.qualities.filter(quality => quality.width === variant.width &&
    quality.height === variant.height && quality.bitrate === variant.bandwidth);
  return matches.length === 1 ? matches[0] : undefined;
}

/** A manual bitrate change must stay on the audio rendition already playing. */
export function variantForQuality(path: Path, variants: Variant[], id: string | null) {
  if (!id) return undefined;
  const active = variants.find(track => track.active);
  return variants.find(track => (!active || track.audioId === active.audioId) &&
    qualityForVariant(path, track)?.id === id);
}

/** A progressive source the W3C backend can't open may have an HLS path for
 * the same release. Never switch to an unrelated source or timeline. */
export function fileHlsFallback(plan: PlaybackPlan, direct: Path) {
  const hls = plan.paths.filter(path => path.transport === 'hls' && path.readiness !== 'unavailable');
  return hls.find(path => path.id === plan.fallback.pathId) ?? hls.find(path =>
    Boolean(direct.sourceId && direct.timelineId) && path.sourceId === direct.sourceId &&
    path.timelineId === direct.timelineId && path.edition === direct.edition,
  );
}

export function fileOpenTimeout(fallback: Path | undefined) {
  return fallback ? 3_000 : 15_000;
}
