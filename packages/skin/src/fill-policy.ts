import { parseColour } from './screen/colour';

/** The backing surface already supplies the shell's opaque page fill. */
export function sameOpaqueFill(fill: unknown, backing: string): boolean {
  if (typeof fill !== 'string') return false;
  const a = parseColour(fill);
  const b = parseColour(backing);
  return !!a && !!b && a.a === 1 && b.a === 1 && a.r === b.r && a.g === b.g && a.b === b.b;
}
