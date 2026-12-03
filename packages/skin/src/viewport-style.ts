import type { Viewport } from './css';

type Insets = Viewport['insets'];
type Read = [key: keyof Viewport, value: unknown];
type InsetRead = [key: keyof Insets, value: number];

interface Translation<T> {
  fields: Read[];
  insets: InsetRead[];
  value: T;
  signature: string;
}

/** Cache a pure style translation on the viewport fields it actually uses.
 * Equal output can keep its identity even when an input changed (for example a clamped height). */
export function memoizeViewportStyle<T>(translate: (viewport: Viewport) => T): (viewport: Viewport) => T {
  const entries: Translation<T>[] = [];
  return viewport => {
    for (const entry of entries) {
      if (entry.fields.every(([key, value]) => Object.is(viewport[key], value))
        && entry.insets.every(([key, value]) => Object.is(viewport.insets[key], value))) return entry.value;
    }
    const fields = new Set<keyof Viewport>();
    const sides = new Set<keyof Insets>();
    let insetsView: Insets | undefined;
    const view = new Proxy(viewport, {
      get(target, key: keyof Viewport) {
        if (key === 'insets') {
          return insetsView ??= new Proxy(target.insets, {
            get(inside, side: keyof Insets) {
              sides.add(side);
              return inside[side];
            },
          });
        }
        fields.add(key);
        return target[key];
      },
    });
    const result = translate(view);
    const signature = JSON.stringify(result);
    const value = entries.find(entry => entry.signature === signature)?.value ?? result;
    entries.unshift({
      fields: Array.from(fields, key => [key, viewport[key]]),
      insets: Array.from(sides, key => [key, viewport.insets[key]]),
      value,
      signature,
    });
    if (entries.length > 4) entries.pop();
    return value;
  };
}
