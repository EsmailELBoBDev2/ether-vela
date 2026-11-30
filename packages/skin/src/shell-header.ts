import type { RNode } from './resolve';
import type { Css } from './translate';

type Box = Extract<RNode, { kind: 'box' }>;

// The first navigation landmark before the route slot is the shell's main navigation.
// Skip drawers and the phone's bottom dock when looking for a top header.
export function shellHeader(root: RNode): Box[] {
  const headers: Box[] = [];
  function visit(node: RNode): boolean {
    if (node.kind === 'slot') return node.slot === 'children';
    if (node.kind !== 'box') return false;
    const style = node.base.style;
    if (node.role === 'navigation' && (style.position !== 'absolute' || style.top && style.bottom !== '0px')) {
      headers.push(node);
      // Continue past an overlay to support breakpoint-specific alternative bars.
      return style.position !== 'absolute';
    }
    return node.children.some(visit);
  }
  visit(root);
  return headers;
}

/** A skin can paint the bar on the navigation box or on a decorative fill inside it. */
export function headerFill(node: RNode): boolean {
  if (node.kind !== 'box' || node.press || node.children.length) return false;
  const style = node.base.style;
  return style.position === 'absolute' && style['pointer-events'] === 'none'
    && (style.inset === '0px' || (style.top === '0px' && style.left === '0px' && style.right === '0px'
      && (style.bottom === '0px' || style.height === '100%')));
}

export function clearHeaderPaint(style: Css): void {
  for (const key of ['background-color', 'background-image', 'backdrop-filter', 'box-shadow',
    'border', 'border-width', 'border-bottom', 'border-bottom-width']) delete style[key];
}

export function heroBehindHeader(heroEnd: number, scrollY: number, headerHeight: number): boolean {
  return heroEnd <= 0 || heroEnd - scrollY > headerHeight;
}

/** Extend the bar only by the safe-area clearance its skin has yet to provide. */
export function headerTopClearance(inset: number, top: unknown, padding: unknown): number {
  return Math.max(0, inset - (typeof top === 'number' ? top : 0) - (typeof padding === 'number' ? padding : 0));
}
