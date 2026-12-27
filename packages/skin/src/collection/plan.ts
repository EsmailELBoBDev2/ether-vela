import { drawnAs } from '@vela/core';
import { I18nManager } from 'react-native';
import { fill, fillRow, holds, type RNode } from '../resolve';
import { items } from '../screen/items';
import { boxStyle, INHERITED, textStyle } from '../translate';
import { rowLinkAvailable } from '../row-link-available';
import { inheritText, type InheritedText } from '../text-inheritance';
import type { SkinHost } from '../host';
import type { Ctx, Env } from '../vocabulary';
import { compileCollectionCard, drawingStyle } from './compile';
import type { CollectionCard, CollectionLane, DrawingCommand } from './contract';

type Repeat = Extract<RNode, { kind: 'repeat' }>;
type Box = Extract<RNode, { kind: 'box' }>;
type Compiler = Exclude<ReturnType<typeof compileCollectionCard>, { unsupported: string }>;
type BindSource = { loaded: number; context(index: number): Ctx | undefined };

export interface LanePlan {
  lane: CollectionLane;
  loaded: number;
  bind(index: number): CollectionCard | null;
  select(index: number): { context: Ctx; action: NonNullable<Box['press']>['action']; arg: string } | undefined;
  openEnd?(index: number): boolean;
  loadNext?(): void;
}

export interface CollectionPlan {
  key: string;
  mode: 'grid' | 'rows';
  horizontal?: boolean;
  lanes: LanePlan[];
  header: readonly RNode[];
  height?: number;
  loadMoreRows?(): void;
}

const gridSources = new Set(['library.items', 'library.collections', 'collection.items', 'search.titles',
  'search.sectionResults', 'live.channels', 'live.favorites']);
const rowSources = new Set(['home.rows', 'library.rows', 'detail.related']);
const n = (value: unknown) => typeof value === 'number' ? value : 0;
const dimension = (value: unknown, parent: number, fallback = 0): number => typeof value === 'number' ? value
  : typeof value === 'string' && value.endsWith('%') ? parent * Number.parseFloat(value) / 100 : fallback;

function ownStyle(node: RNode, c: Ctx, host: SkinHost, inherited: InheritedText) {
  const source = node.states.find(state => holds(state.when, c, host.env))?.layer.style ?? node.base.style;
  const rows = Object.fromEntries(Object.entries(source).flatMap(([key, value]) => {
    const result = fillRow(key, value, c, host.env);
    return result === undefined ? [] : [[key, result]];
  }));
  const text = inheritText(inherited, Object.fromEntries(Object.entries(rows).filter(([key]) => INHERITED.has(key))), host.viewport);
  const measure = { viewport: host.viewport, fontSize: text.fontSize, axis: 'x' as const, scaleViewportUnits: true };
  return { ...boxStyle(rows, measure), text: textStyle(text.rows, measure).style, inherited: text };
}

/** Derive a fixed outer extent from the authored flow and max text lines. Native Yoga lays out
 * the individual commands at this width. Absolute artwork, badges and progress take no flow. */
export function collectionCardHeight(commands: DrawingCommand[], width: number, fontScale: number): number {
  const childLists: DrawingCommand[][] = Array.from({ length: commands.length + 1 }, () => []);
  const indexes = new Map<DrawingCommand, number>();
  commands.forEach((command, index) => {
    childLists[command.parent + 1]!.push(command);
    indexes.set(command, index);
  });
  const height = (command: DrawingCommand, maxWidth: number): number => {
    const { style } = command;
    if (style.position === 'absolute') return 0;
    const wide = dimension(style.width, maxWidth, maxWidth);
    const padding = n(style.paddingTop) + n(style.paddingBottom);
    const horizontal = style.flexDirection === 'row' || style.flexDirection === 'row-reverse';
    const innerWidth = Math.max(0, wide - n(style.paddingLeft) - n(style.paddingRight));
    const children = childLists[indexes.get(command)! + 1] ?? [];
    const flow = children.filter(child => child.style.position !== 'absolute');
    const heights = flow.map(child => height(child, innerWidth));
    const childHeight = horizontal ? Math.max(0, ...heights)
      : heights.reduce((sum, value) => sum + value, 0) + Math.max(0, heights.length - 1) * n(style.rowGap);
    const line = n(style.lineHeight) || (n(style.fontSize) || 16) * 1.24;
    const measured = command.kind === 'text' ? line * fontScale * (command.lines ?? 1) : childHeight + padding;
    return Math.max(n(style.minHeight), dimension(style.height, 0, n(style.aspectRatio) ? wide / n(style.aspectRatio) : measured))
      + n(style.marginTop) + n(style.marginBottom);
  };
  return Math.ceil(Math.max(0, ...childLists[0]!.map(command => height(command, width))));
}

function source(over: string, repeat: Repeat, ctx: Ctx, env: Env): BindSource {
  const cards = over === 'row.items' ? ctx.row?.items : over === 'library.items' ? env.library?.model?.items
    : over === 'collection.items' ? env.collection?.model?.items
    : over === 'library.collections' ? env.library?.extras?.collections : undefined;
  const limit = repeat.implicitLimit ? Infinity : repeat.limit;
  if (cards) return { loaded: Math.min(cards.length, limit),
    context: index => cards[index] && index < limit ? { ...ctx, card: cards[index], index } : undefined };
  const contexts = items(repeat, ctx, env);
  return { loaded: contexts.length, context: index => contexts[index] };
}

function laneFor(box: Box, repeat: Repeat, ctx: Ctx, host: SkinHost, inherited: InheritedText,
  available: number, fontScale: number, horizontal: boolean, id: string): LanePlan | undefined {
  const { env } = host;
  if (repeat.items || repeat.when.length || ctx.screen) return;
  const compiler = compileCollectionCard(repeat.item);
  if ('unsupported' in compiler) return;
  const values = source(repeat.over, repeat, ctx, env);
  const sample = values.context(0);
  if (!sample || compiler.targetCount(sample, env) !== 1) return;
  const { style, fx, inherited: parent } = ownStyle(box, ctx, host, inherited);
  const leading = I18nManager.isRTL ? n(style.paddingRight) : n(style.paddingLeft);
  const trailing = I18nManager.isRTL ? n(style.paddingLeft) : n(style.paddingRight);
  const usable = Math.max(1, available - leading - trailing);
  const gap = n(style.columnGap);
  const columns = horizontal ? 1 : (fx.grid?.count ?? Math.max(1, Math.floor((usable + gap) / ((fx.grid?.min || usable) + gap))));
  const cardCompiler = (context: Ctx): Compiler | undefined => {
    if (!context.card?.network || env.route !== 'home' || !host.doc.networkTile) return compiler;
    const network = compileCollectionCard(host.doc.networkTile);
    return 'unsupported' in network ? undefined : network;
  };
  const options = {
    viewport: host.viewport, inherited: parent,
    image: (src: string, server?: string) => {
      const image = host.image(src, server);
      return image && typeof image === 'object' && image.uri ? { uri: image.uri, headers: image.headers } : undefined;
    },
  };
  const bind = (index: number) => {
    const context = values.context(index);
    if (!context) return null;
    const active = cardCompiler(context);
    if (!active || active.targetCount(context, env) !== 1) return null;
    return active.bind(`${context.card?.id ?? context.ch?.id ?? index}:${index}`, context, env, options);
  };
  const drawing = bind(0);
  if (!drawing) return;
  const rootWidth = drawing.rest.find(command => typeof command.style.width === 'number')?.style.width;
  const cardWidth = horizontal ? n(rootWidth) : (usable - gap * (columns - 1)) / columns;
  if (cardWidth <= 0) return;
  const cardHeight = collectionCardHeight(drawing.rest, cardWidth, fontScale);
  if (cardHeight <= 0) return;
  const model = repeat.over === 'library.items' ? env.library?.model : repeat.over === 'collection.items' ? env.collection?.model : undefined;
  const scope = repeat.over === 'library.items' ? 'library' : 'collection';
  const end = horizontal && box.children.find(node => node.kind === 'widget' && node.widget === 'rowLink' && node.params.end === 'true');
  const seeAll = end && ctx.row && rowLinkAvailable(ctx.row, host.openRow, values.loaded);
  const endStyle = seeAll && end ? ownStyle(end, ctx, host, parent) : null;
  const label = endStyle ? 'See all ›' : '';
  function bindEnd(): CollectionCard | null {
    if (!endStyle || !ctx.row) return null;
    const rest: DrawingCommand[] = [
      { kind: 'box', parent: -1, style: drawingStyle({ ...endStyle.style, width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center' }) },
      { kind: 'text', parent: 0, text: label, lines: 1,
        style: drawingStyle({ ...endStyle.text, fontSize: endStyle.inherited.fontSize }) },
    ];
    const focused = rest.map((command, i) => i ? command : { ...command, style: {
      ...command.style, outlineWidth: 2, outlineColor: endStyle.text.color as string ?? '#ffffff',
    } });
    return { id: `end:${ctx.row.id}`, label, rest, focused };
  }
  return {
    lane: { id, total: values.loaded + (seeAll ? 1 : model?.more
      ? Math.max(1, (('total' in model ? model.total : undefined) ?? values.loaded + 24) - (('startOffset' in model ? model.startOffset : 0) ?? 0) - values.loaded) : 0),
      cardWidth, cardHeight, columnGap: gap, rowGap: n(style.rowGap), columns, leading, trailing },
    loaded: values.loaded + (seeAll ? 1 : 0),
    bind: index => index === values.loaded && seeAll ? bindEnd() : bind(index),
    select: index => {
      const context = values.context(index);
      const press = context && cardCompiler(context)?.press(context, env);
      return context && press ? { context, action: press.action, arg: fill(press.arg, context, env) } : undefined;
    },
    openEnd: seeAll && ctx.row ? index => {
      if (index !== values.loaded) return false;
      host.openRow?.({ ...ctx.row!, card: ctx.row!.card ?? env.library?.model?.presentation?.card });
      return true;
    } : undefined,
    loadNext: model?.more && env.library?.viewLoad !== 'failed' ? () => host.loadMore(scope, '') : undefined,
  };
}

const visible = (node: RNode, c: Ctx, env: Env) => holds(node.when, c, env);

function findRail(node: RNode, ctx: Ctx, env: Env): { box: Box; repeat: Repeat } | undefined {
  if (node.kind !== 'box' || !visible(node, ctx, env)) return;
  const repeat = node.children.find((child): child is Repeat => child.kind === 'repeat' && child.over === 'row.items');
  if (repeat) return { box: node, repeat };
  for (const child of node.children) {
    const result = findRail(child, ctx, env);
    if (result) return result;
  }
}

function isSentinel(node: RNode): boolean {
  return node.kind === 'widget' ? node.widget === 'sentinel' : node.kind === 'box' && node.children.some(child => child.kind === 'widget' && child.widget === 'sentinel');
}

type Split = { candidate: Repeat; box: Box; header: RNode[] };
function split(node: Box, c: Ctx, env: Env): Split | undefined {
  // A route can keep its React content above the collection. Mixed results and content below a
  // collection keep their React layout until the native surface has a corresponding slot.
  for (let i = node.children.length - 1; i >= 0; i--) {
    const child = node.children[i]!;
    if (!visible(child, c, env) || isSentinel(child)) continue;
    if (child.kind === 'repeat' && (gridSources.has(child.over) || rowSources.has(child.over))) {
      return { candidate: child, box: node, header: node.children.slice(0, i) };
    }
    if (child.kind !== 'box' || child.press) return;
    const nested = split(child, c, env);
    if (!nested) return;
    const before = node.children.slice(0, i);
    return { ...nested, header: nested.header.length ? [...before, { ...child, children: nested.header }] : before };
  }
}

function heading(node: RNode, ctx: Ctx, env: Env): RNode | undefined {
  if (!visible(node, ctx, env)) return;
  if (node.kind === 'widget' && node.widget === 'rowLink' && !node.params.end || node.kind === 'text' && node.role === 'heading') return node;
  if (node.kind === 'box') {
    for (const child of node.children) {
      const found = heading(child, ctx, env);
      if (found) return found;
    }
  }
}

export function planCollection(node: Box, ctx: Ctx, host: SkinHost, inherited: InheritedText, width: number,
  fontScale: number, route: boolean, horizontal: boolean, allowRows: boolean): CollectionPlan | undefined {
  if (!host.nativeCollections || ctx.screen || width <= 0 || (!route && !horizontal)) return;
  const { env } = host;
  if (horizontal) {
    const rail = findRail(node, ctx, env);
    if (!rail || rail.box !== node || !ctx.row) return;
    const lane = laneFor(node, rail.repeat, ctx, host, inherited, width, fontScale, true, drawnAs(ctx.row));
    if (!lane) return;
    const style = ownStyle(node, ctx, host, inherited).style;
    return { key: lane.lane.id, mode: 'rows', lanes: [lane], horizontal: true, header: [],
      height: lane.lane.cardHeight + n(style.paddingTop) + n(style.paddingBottom) };
  }
  if (!['home', 'library', 'search', 'collection', 'live', 'title'].includes(env.route)) return;
  const found = split(node, ctx, env);
  if (!found) return;
  if (rowSources.has(found.candidate.over)) {
    if (!allowRows) return;
    const rowItems = items(found.candidate, ctx, env, host.doc.document.traits?.progressFirst);
    if (!rowItems.length || rowItems.some(item => item.row?.surface)) return;
    const lanes: LanePlan[] = [];
    for (const context of rowItems) {
      if (!context.row) return;
      const rail = findRail(found.candidate.item, context, env);
      if (!rail) return;
      const rowStyle = ownStyle(found.candidate.item, context, host, inherited);
      const plan = laneFor(rail.box, rail.repeat, context, host, rowStyle.inherited, width, fontScale, true, context.key ?? drawnAs(context.row));
      if (!plan) return;
      const title = heading(found.candidate.item, context, env);
      const railStyle = ownStyle(rail.box, context, host, inherited).style;
      const titleStyle = title && ownStyle(title, context, host, rowStyle.inherited);
      const text = title?.kind === 'text' ? fill(title.text, context, env) : context.row.name;
      plan.lane.heading = titleStyle ? { text, style: drawingStyle({ ...titleStyle.text, fontSize: titleStyle.inherited.fontSize }),
        height: titleStyle.inherited.fontSize * fontScale * 1.3 + n(railStyle.paddingTop) + n(rowStyle.style.rowGap) } : undefined;
      plan.lane.rowGap = n(railStyle.paddingBottom) + n(rowStyle.style.paddingBottom);
      lanes.push(plan);
    }
    return { key: `${env.entry}:${found.candidate.over}`, mode: 'rows', lanes, header: found.header,
      loadMoreRows: env.route === 'home' && env.home?.nextCursor ? () => host.loadMore('home', '') : undefined };
  }
  const lane = laneFor(found.box, found.candidate, ctx, host, inherited, width, fontScale, false, found.candidate.over);
  if (!lane || found.box.base.style.display !== 'grid') return;
  const m = env.library?.model;
  const key = JSON.stringify([env.entry, found.candidate.over, env.query, m?.id, m?.sort, m?.direction, m?.query,
    m?.kindFilter, m?.genreFilter, m?.facetFilters, m?.playedFilter, m?.favoriteFilter, m?.yearFilter, m?.startOffset]);
  return { key, mode: 'grid', lanes: [lane], header: found.header };
}
