import type { GuideProgramme, RecordingMark } from '@vela/core';

type Marks = ReadonlyMap<string, RecordingMark>;

/** Keep the same snapshot when a different row's mark changes. */
export function recordingMarkSelection(programmes: readonly Pick<GuideProgramme, 'id'>[]) {
  let source: Marks | undefined;
  let selected: Marks | undefined;
  let ids: Set<string> | undefined;
  return (marks: Marks | undefined): Marks | undefined => {
    if (marks === source) return selected;
    source = marks;
    if (!marks?.size) return selected = undefined;
    ids ??= new Set(programmes.map(programme => programme.id));
    const next = new Map<string, RecordingMark>();
    for (const [id, mark] of marks) {
      if (ids.has(id)) next.set(id, mark);
    }
    if (!next.size) return selected = undefined;
    if (selected?.size === next.size && [...next].every(([id, mark]) => selected?.get(id) === mark)) return selected;
    return selected = next;
  };
}
