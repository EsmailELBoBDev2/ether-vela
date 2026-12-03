import type { Viewport } from './css';

type ViewportRead = (viewport: Viewport) => unknown;

interface Translation<T> {
  inputs: { read: ViewportRead; value: unknown }[];
  value: T;
  signature: string;
}

/** Cache a pure style translation on the viewport fields it actually uses.
 * Equal output can keep its identity even when an input changed (for example a clamped height). */
export function memoizeViewportStyle<T>(translate: (viewport: Viewport) => T): (viewport: Viewport) => T {
  const entries: Translation<T>[] = [];
  return viewport => {
    const hit = entries.find(entry => entry.inputs.every(({ read, value }) => Object.is(read(viewport), value)));
    if (hit) return hit.value;

    const reads = new Map<PropertyKey, ViewportRead>();
    const insets = new Map<PropertyKey, ViewportRead>();
    const view = new Proxy(viewport, {
      get(target, key: keyof Viewport) {
        if (key === 'insets') {
          return new Proxy(target.insets, {
            get(inside, side: keyof Viewport['insets']) {
              if (!insets.has(side)) insets.set(side, next => next.insets[side]);
              return inside[side];
            },
          });
        }
        if (!reads.has(key)) reads.set(key, next => next[key]);
        return target[key];
      },
    });
    const result = translate(view);
    const signature = JSON.stringify(result);
    const value = entries.find(entry => entry.signature === signature)?.value ?? result;
    const inputs = [...reads.values(), ...insets.values()].map(read => ({ read, value: read(viewport) }));
    entries.unshift({ inputs, value, signature });
    if (entries.length > 4) entries.pop();
    return value;
  };
}
