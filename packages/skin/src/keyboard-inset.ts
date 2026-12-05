export interface KeyboardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The part of this surface still covered by the keyboard, after any host resize. */
export function keyboardInset(surface: KeyboardRect, keyboard: KeyboardRect | undefined): number {
  if (!keyboard || keyboard.width <= 0 || keyboard.height <= 0
    || keyboard.x >= surface.x + surface.width || keyboard.x + keyboard.width <= surface.x
    || keyboard.y + keyboard.height <= surface.y) return 0;
  return Math.ceil(Math.max(0, Math.min(surface.height, surface.y + surface.height - keyboard.y)));
}

/** Scroll only as far as needed to show the whole control. */
export function keyboardScrollDelta(top: number, height: number, visibleTop: number, visibleBottom: number): number {
  if (top < visibleTop || height >= visibleBottom - visibleTop) return top - visibleTop;
  return Math.max(0, top + height - visibleBottom);
}

interface VerticalBounds {
  top: number;
  height: number;
}

/** Reveal the action with the focused field whenever both fit in the scroll region. */
export function keyboardFormScrollDelta(field: VerticalBounds, action: VerticalBounds | undefined, visibleTop: number, visibleBottom: number): number {
  if (action && action.height > 0) {
    const top = Math.min(field.top, action.top);
    const bottom = Math.max(field.top + field.height, action.top + action.height);
    if (bottom - top <= visibleBottom - visibleTop) return keyboardScrollDelta(top, bottom - top, visibleTop, visibleBottom);
  }
  return keyboardScrollDelta(field.top, field.height, visibleTop, visibleBottom);
}
