import { expect, test } from 'bun:test';
import { cloneJson } from '@vela/protocol/clone-json';

test('snapshots playback data when structuredClone is absent', () => {
  const native = Object.getOwnPropertyDescriptor(globalThis, 'structuredClone');
  Reflect.deleteProperty(globalThis, 'structuredClone');
  try {
    const plan = {
      revision: 2,
      selectedSubtitleTrackId: null,
      paths: [{ id: 'direct', boundaries: [{ atSeconds: 1, independent: true }] }],
      live: { edgeAt: '2026-12-04T03:00:00Z' },
    };
    const snapshot = cloneJson(plan);
    expect(snapshot).toEqual(plan);
    plan.paths[0]!.boundaries[0]!.atSeconds = 4;
    plan.live.edgeAt = '2026-12-04T03:01:00Z';
    expect(snapshot.paths[0]!.boundaries[0]!.atSeconds).toBe(1);
    expect(snapshot.live.edgeAt).toBe('2026-12-04T03:00:00Z');
    expect(cloneJson(undefined)).toBeUndefined();
  } finally {
    if (native) Object.defineProperty(globalThis, 'structuredClone', native);
  }
});

test('uses the runtime clone when available', () => {
  const native = Object.getOwnPropertyDescriptor(globalThis, 'structuredClone');
  let called = false;
  Object.defineProperty(globalThis, 'structuredClone', {
    configurable: true,
    value: <T>(value: T) => { called = true; return value; },
  });
  try {
    expect(cloneJson({ revision: 4 })).toEqual({ revision: 4 });
    expect(called).toBe(true);
  } finally {
    if (native) Object.defineProperty(globalThis, 'structuredClone', native);
    else Reflect.deleteProperty(globalThis, 'structuredClone');
  }
});
