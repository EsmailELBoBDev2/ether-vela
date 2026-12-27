import { artworkPresentation } from '../artwork-fit';
import type { Viewport } from '../css';
import { SYMBOLS } from '../icons';
import { fill, fillRow, holds, type CssT, type RNode, type RPress } from '../resolve';
import { inheritText, ROOT_TEXT, type InheritedText } from '../text-inheritance';
import { boxStyle, INHERITED, textStyle, type Css } from '../translate';
import { collection, VOCABULARY, type Ctx, type Env } from '../vocabulary';
import type { CollectionCard, DrawingCommand, DrawingStyle } from './contract';

type Source = { uri: string; headers?: Record<string, string> };
type Options = {
  viewport: Viewport;
  inherited?: InheritedText;
  image: (src: string, server?: string) => Source | undefined;
};
type Bind = (out: DrawingCommand[], parent: number, text: InheritedText, focused: boolean,
  group: boolean, c: Ctx, env: Env, options: Options) => void;

const omit = new Set(['animation', 'transition', 'transitionProperty', 'transitionDuration',
  'transitionTimingFunction', 'transitionDelay', 'pointerEvents']);

export function drawingStyle(style: object): DrawingStyle {
  const output: Record<string, DrawingStyle[string]> = {};
  for (const [key, value] of Object.entries(style)) {
    if (!omit.has(key) && (typeof value === 'number' || typeof value === 'string' || Array.isArray(value))) output[key] = value;
  }
  return output;
}
const cacheLimit = 64;

function styleBinder(source: CssT | undefined) {
  const fixed: Css = {};
  const dynamic = Object.entries(source ?? {}).filter(([row, value]) => {
    if (typeof value !== 'string') return true;
    fixed[row] = value;
    return false;
  });
  if (!dynamic.length) return () => fixed;
  return (c: Ctx, env: Env) => {
    const css = { ...fixed };
    for (const [row, value] of dynamic) {
      const bound = fillRow(row, value, c, env);
      if (bound !== undefined) css[row] = bound;
    }
    return css;
  };
}

function layerBinder(layer: RNode['base']) {
  return { style: styleBinder(layer.style), focus: styleBinder(layer.focus), hover: styleBinder(layer.hover),
    groupFocus: styleBinder(layer.groupFocus) };
}

export type CardCompilation =
  | { unsupported: string }
  | { bind(id: string, c: Ctx, env: Env, options: Options): CollectionCard;
      press(c: Ctx, env: Env): RPress | undefined;
      targetCount(c: Ctx, env: Env): number };

const templates = new WeakMap<RNode, CardCompilation>();

/** Walk the resolved template once. Visibility, state and holes are evaluated for each loaded card.
 * A second bounded cache per node retains translated paint and geometry at the current viewport. */
export function compileCollectionCard(root: RNode): CardCompilation {
  const existing = templates.get(root);
  if (existing) return existing;
  let unsupported: string | undefined;
  const targets: { node: Extract<RNode, { kind: 'box' }>; when: RNode['when'] }[] = [];
  const compile = (node: RNode, ancestors: RNode['when'] = []): Bind => {
    const when = [...ancestors, ...node.when];
    if (node.kind === 'widget' && (node.widget === 'observe' || node.widget === 'cardPreviewTitle' || node.widget === 'cardPreview')) return () => {};
    if (node.kind === 'repeat' && node.over === 'card.contextParts') {
      const item = compile(node.item, when);
      return (out, parent, text, focused, group, c, env, options) => {
        if (!holds(node.when, c, env)) return;
        for (const context of collection(node.over, c, env, node.limit)) item(out, parent, text, focused, group, context, env, options);
      };
    }
    if (node.kind !== 'box' && node.kind !== 'image' && node.kind !== 'text' && node.kind !== 'icon') {
      unsupported ??= node.kind === 'widget' ? `widget ${node.widget}` : node.kind === 'repeat' ? `repeat ${node.over}` : node.kind;
      return () => {};
    }
    if (node.kind === 'text' && (node.summary || node.spans?.length)) unsupported ??= 'rich text';
    if (node.kind === 'box' && (node.pager || node.fit || node.profileMenu || node.escape)) unsupported ??= 'interactive box';
    if (node.kind === 'box' && node.press) targets.push({ node, when });
    const symbol = node.kind === 'icon' && node.symbol ? SYMBOLS[node.symbol] : undefined;
    if (symbol?.layers && node.kind === 'icon' && !node.paths) unsupported ??= 'multicolour icon';
    const base = layerBinder(node.base);
    const states = node.states.map(state => ({ when: state.when, source: state.layer, layer: layerBinder(state.layer) }));
    const children = node.kind === 'box' ? node.children.slice().sort((a, b) => a.order - b.order).map(child => compile(child, when)) : [];
    const fallback = node.kind === 'image' && node.fallback ? compile(node.fallback) : undefined;
    let viewport: Viewport | undefined;
    const styles = new Map<string, { style: DrawingStyle; text: InheritedText; hidden?: boolean; fit?: string; lines?: number }>();
    return (out, parent, inherited, focused, group, c, env, options) => {
      if (!holds(node.when, c, env)) return;
      const state = states.find(s => holds(s.when, c, env));
      const ownFocus = focused && node.kind === 'box' && !!node.press;
      const rows = { ...(state?.layer.style ?? base.style)(c, env),
        ...(group ? (state?.source?.groupFocus ? state.layer.groupFocus : base.groupFocus)(c, env) : {}),
        ...(ownFocus ? (state?.source?.focus ? state.layer.focus : node.base.focus ? base.focus : env.tv ? base.hover : base.focus)(c, env) : {}) };
      if (env.still) {
        delete rows.scale;
        delete rows.translate;
        delete rows.rotate;
      }
      if (viewport !== options.viewport) {
        viewport = options.viewport;
        styles.clear();
      }
      const key = JSON.stringify([inherited, rows]);
      let paint = styles.get(key);
      if (!paint) {
        const inheritedRows = Object.fromEntries(Object.entries(rows).filter(([row]) => INHERITED.has(row)));
        const text = inheritText(inherited, inheritedRows, viewport);
        const measure = { viewport, fontSize: text.fontSize, axis: 'x' as const, scaleViewportUnits: true };
        const { style, fx } = boxStyle(rows, measure);
        const lettering = node.kind === 'box' || node.kind === 'image' ? undefined : textStyle(text.rows, measure);
        const output = { ...style, ...lettering?.style };
        if (lettering) output.fontSize = text.fontSize;
        paint = { style: drawingStyle(output),
          text, hidden: fx.hidden, fit: fx.contentFit, lines: lettering?.numberOfLines };
        if (styles.size >= cacheLimit) styles.clear();
        styles.set(key, paint);
      }
      if (paint.hidden) return;
      const style = paint.style;
      const index = out.length;
      switch (node.kind) {
        case 'box':
          out.push({ parent, style, kind: 'box' });
          for (const child of children) child(out, index, paint.text, focused, node.group ? ownFocus : group, c, env, options);
          break;
        case 'image': {
          const src = fill(node.src, c, env);
          const artwork = c.searchResult?.card;
          const server = artwork && [artwork.poster, artwork.backdrop, artwork.logo, artwork.thumbnail].includes(src) ? c.searchSection?.id : undefined;
          const source = src ? options.image(src, server) : undefined;
          const fit = node.artworkFitBinding && !c.screen ? VOCABULARY[node.artworkFitBinding]?.(c, env) : undefined;
          const { contentFit, inset } = artworkPresentation(fit === 'contain' || fit === 'cover' ? fit : undefined,
            (paint.fit as Parameters<typeof artworkPresentation>[1]) ?? (node.artworkFitBinding ? 'cover' : 'fill'));
          const alternative: DrawingCommand[] = [];
          fallback?.(alternative, -1, paint.text, focused, group, c, env, options);
          out.push({ parent, style, kind: 'image', uri: source?.uri ?? '', headers: source?.headers,
            fit: contentFit, inset: inset || undefined, fallback: alternative.length ? alternative : undefined });
          break;
        }
        case 'text': out.push({ parent, style, kind: 'text', text: fill(node.text, c, env), lines: paint.lines }); break;
        case 'icon': out.push({ parent, style, kind: 'icon', paths: node.paths ?? symbol?.paths ?? [],
          viewBox: node.viewBox ?? symbol?.viewBox, stroke: !node.paths && symbol?.stroke, fillRule: node.fillRule }); break;
      }
    };
  };
  const draw = compile(root);
  if (!targets.length) unsupported ??= 'no press target';
  const active = (c: Ctx, env: Env) => targets.filter(({ node, when }) =>
    holds(when, c, env) && !(node.disabled?.length && holds(node.disabled, c, env)));
  const target = (c: Ctx, env: Env) => {
    const visible = active(c, env);
    return visible.length === 1 ? visible[0]?.node : undefined;
  };
  const result: CardCompilation = unsupported ? { unsupported } : {
    bind(id, c, env, options) {
      const rest: DrawingCommand[] = [], focused: DrawingCommand[] = [];
      draw(rest, -1, options.inherited ?? ROOT_TEXT, false, false, c, env, options);
      draw(focused, -1, options.inherited ?? ROOT_TEXT, true, false, c, env, options);
      const control = target(c, env);
      return { id, label: fill(control?.label, c, env) || c.card?.name || id,
        testId: fill(control?.testId, c, env) || undefined, rest,
        focused: JSON.stringify(rest) === JSON.stringify(focused) ? undefined : focused };
    },
    targetCount: (c, env) => active(c, env).length,
    press(c, env) {
      return target(c, env)?.press;
    },
  };
  templates.set(root, result);
  return result;
}
