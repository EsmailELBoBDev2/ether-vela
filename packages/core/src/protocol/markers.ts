// Skip markers (protocol README, "Skip markers"): the skip ranges a plan carries, and
// the one the position is inside. Adapters that read ranges from a server of another kind (Plex
// markers, Jellyfin media segments) shape them here, so every plan carries them the same way.
import type { SkipMarker } from '../wire';

export function isSkipMarkerKind(kind: unknown): kind is SkipMarker['kind'] {
  return kind === 'intro' || kind === 'credits' || kind === 'recap' || kind === 'preview';
}

/**
 * Ranges as a plan carries them: supported kinds, well formed, sorted by start, `final` on
 * the last credits alone (when flagged, or when they reach the end of the title, directly or
 * through trailing previews). Ranges running past the end are cut there. Undefined when
 * none are left: the field is omitted rather than empty.
 */
export function skipMarkers(ranges: readonly SkipMarker[], durationSeconds?: number): SkipMarker[] | undefined {
  const end = durationSeconds && durationSeconds > 0 ? durationSeconds : Number.POSITIVE_INFINITY;
  const kept = ranges
    .filter(r => isSkipMarkerKind(r.kind) && Number.isFinite(r.startSeconds) && Number.isFinite(r.endSeconds) && r.startSeconds >= 0 && r.startSeconds < end)
    .map(r => ({ kind: r.kind, startSeconds: r.startSeconds, endSeconds: Math.min(r.endSeconds, end), final: r.final === true }))
    .filter(r => r.endSeconds > r.startSeconds)
    .sort((a, b) => a.startSeconds - b.startSeconds);
  if (!kept.length) return undefined;
  let last = -1;
  kept.forEach((r, i) => { if (r.kind === 'credits') last = i; });
  // Walk the uninterrupted preview coverage back from the known end. A gap can contain a scene.
  let tailStart = end;
  for (let i = kept.length - 1; i > last; i--) {
    const r = kept[i]!;
    if (r.kind !== 'preview' || r.endSeconds < tailStart) break;
    tailStart = r.startSeconds;
  }
  return kept.map(({ final, ...r }, i) => {
    const tail = i === last && (final || (Number.isFinite(end) && r.endSeconds >= tailStart));
    return tail ? { ...r, final: true } : r;
  });
}

/** The range the position is inside, or null. */
export function markerAt(markers: readonly SkipMarker[] | undefined, seconds: number): SkipMarker | null {
  if (!markers || !Number.isFinite(seconds)) return null;
  return markers.find(m => isSkipMarkerKind(m.kind) && seconds >= m.startSeconds && seconds < m.endSeconds) ?? null;
}

/** What the player's skip button does here: skip to a range's end, or start the next episode. */
export type SkipAction = { kind: SkipMarker['kind']; toSeconds: number } | { kind: 'next' };

/**
 * Inside a range, seek to its end or start the next episode from final credits.
 * Outside a range, there is no skip action.
 */
export function skipAction(markers: readonly SkipMarker[] | undefined, seconds: number, hasNext: boolean): SkipAction | null {
  const marker = markerAt(markers, seconds);
  if (!marker) return null;
  if (marker.kind === 'credits' && marker.final && hasNext) return { kind: 'next' };
  return { kind: marker.kind, toSeconds: marker.endSeconds };
}
