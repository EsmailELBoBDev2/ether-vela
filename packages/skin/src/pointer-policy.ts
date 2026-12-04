export type PointerMode = 'auto' | 'none';

/** CSS none is inherited but descendants can opt back in. Native none blocks an entire
 * subtree, so boxes pass through while the renderer carries the inherited policy. */
export function pointerPolicy(own: unknown, inherited: PointerMode) {
  const content: PointerMode = own === 'none' ? 'none' : own === 'auto' || own === 'box-none' ? 'auto' : inherited;
  return { content, box: content === 'none' || own === 'box-none' ? 'box-none' as const : 'auto' as const };
}

/** Web inherits CSS pointer events. Native views carry the policy to their children explicitly. */
export function boxPointerPolicy(own: unknown, inherited: PointerMode, web: boolean, preserveTvFocus = false) {
  if (web) return { style: {}, content: 'auto' as const };
  const { box, content } = pointerPolicy(own, inherited);
  return { style: { pointerEvents: preserveTvFocus ? 'auto' as const : box }, content };
}

export function pressPointerEvents(content: PointerMode, web: boolean, preserveTvFocus: boolean) {
  if (web) return undefined;
  return preserveTvFocus ? 'auto' : content;
}
