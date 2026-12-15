import { hexColour, parseColour } from './screen/colour';

let supported = false;

/** A host can draw a backdrop blur behind a skin surface. */
export function setBackdropBlurSupported(value: boolean): void {
  supported = value;
}

export function supportsBackdropBlur(): boolean {
  return supported;
}

/** Preserve the panel's hue when the host cannot blur the content behind it. */
export function blurSurfaceBackground(background: string, canBlur: boolean): string {
  if (canBlur) return background;
  const colour = parseColour(background);
  // A transparent wrapper has no panel paint of its own.
  return colour && colour.a > 0 && colour.a < 1 ? hexColour({ ...colour, a: 1 }) : background;
}
