import { holds, type RNode } from './resolve';
import type { Css } from './translate';
import type { Ctx, Env } from './vocabulary';

type Box = Extract<RNode, { kind: 'box' }>;

// The first top navigation landmark before the route slot is the shell's header.
// A horizontal region beside the route contains a rail, and a bottom-anchored
// overlay is a dock. Neither is the top bar.
export function shellHeader(root: RNode, ctx: Ctx, env: Env): Box[] {
  const headers: Box[] = [];
  function visit(node: RNode, besideRoute = false): boolean {
    if (node.kind === 'slot') return node.slot === 'children';
    if (node.kind !== 'box') return false;
    const style = (node.states.find(state => holds(state.when, ctx, env))?.layer ?? node.base).style;
    if (style.display === 'none') return false;
    if (node.role === 'navigation' && !besideRoute && isTopHeader(style)) {
      headers.push(node);
      // Continue past an overlay to support breakpoint-specific alternative bars.
      return style.position !== 'absolute';
    }
    const horizontal = besideRoute || String(style['flex-direction']).startsWith('row');
    return node.children.some(child => visit(child, horizontal));
  }
  visit(root);
  return headers;
}

function isTopHeader(style: Box['base']['style']): boolean {
  return style.position !== 'absolute'
    || (!!style.top && style.top !== 'auto' && (style.bottom === undefined || style.bottom === 'auto'));
}

export function heroHeaderMode(hero: boolean, behind: boolean, rowFocused: boolean): 'skin' | 'scrim' | 'solid' {
  if (!hero) return 'skin';
  return behind && !rowFocused ? 'scrim' : 'solid';
}

/** Scroll and focus feed the bar's paint without invalidating its route or every shelf button. */
export function createHeaderPaint() {
  let behind = true;
  let rowFocused = false;
  let mode = heroHeaderMode(true, behind, rowFocused);
  const listeners = new Set<() => void>();
  function update() {
    const next = heroHeaderMode(true, behind, rowFocused);
    if (mode === next) return;
    mode = next;
    for (const listen of listeners) listen();
  }
  return {
    subscribe(listen: () => void) {
      listeners.add(listen);
      return () => { listeners.delete(listen); };
    },
    snapshot: () => mode,
    setHeroBehind(value: boolean) { behind = value; update(); },
    setRowFocused(value: boolean) { rowFocused = value; update(); },
  };
}

export function hasHomeHero(node: RNode | undefined): boolean {
  if (node?.kind === 'repeat') return node.over === 'home.hero' || hasHomeHero(node.item);
  return node?.kind === 'box' && node.children.some(hasHomeHero);
}

/** A skin can paint the bar on the navigation box or on a decorative fill inside it. */
export function headerFill(node: RNode): boolean {
  if (node.kind !== 'box' || node.press || node.children.length) return false;
  const style = node.base.style;
  return style.position === 'absolute' && style['pointer-events'] === 'none'
    && (style.inset === '0px' || (style.top === '0px' && style.left === '0px' && style.right === '0px'
      && (style.bottom === '0px' || style.height === '100%')));
}

/** An inset navigation surface is a distinct frame. Keep it in flow above Home,
 * with its own fill and ink. Edge-to-edge bars may blend with the artwork. */
export function headerSharesHero(node: Box, style: { position?: string; zIndex?: unknown }): boolean {
  if (style.position === 'absolute') return true;
  if (style.position !== 'relative' || !(Number(style.zIndex) > 0)) return false;
  return !node.children.some(child => child.kind === 'box' && headerFill(child)
    && !!child.base.style['background-color'] && !!child.base.style['margin-left'] && !!child.base.style['margin-right']);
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
