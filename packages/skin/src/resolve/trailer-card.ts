import type { RNode, Template, Test } from '../resolve';
import { VOCABULARY } from '../vocabulary';

type RBox = Extract<RNode, { kind: 'box' }>;

const isPreview = (node: RNode) => node.kind === 'widget' && node.widget === 'cardPreview';
const isArt = (node: RNode) => node.kind === 'image' && /^card\.(poster|backdrop)Fit$/.test(node.artworkFitBinding ?? '');
const contains = (node: RNode, test: (node: RNode) => boolean): boolean =>
  test(node) || node.kind === 'box' && node.children.some(child => contains(child, test));
/** A tile that sets a mark of its own over the artwork (a collection's or network's door) is not a film's poster. */
const isDoor = (node: RNode) => contains(node, child => child.kind === 'image' && !isArt(child));
const literal = (value: Template | undefined): string => typeof value === 'object' ? literal(value.fallback) : value ?? '';

/** Paint that belongs to the picture: a full-bleed wash, at rest or on hover. A ring or a border is the card's. */
function washes(node: RNode): boolean {
  if (node.kind !== 'box' || node.children.length || node.when.length) return false;
  const style = node.base.style;
  return !['box-shadow', 'border', 'outline'].some(row => style[row])
    && (literal(style.inset) === '0px' || ['top', 'left', 'right', 'bottom'].every(side => literal(style[side]) === '0px'));
}

export interface TrailerParts {
  /** The widget that plays the trailer, for a picture's height per width. */
  preview(artHeightPerWidth: string): RNode;
  /** The widget that names the film over it. */
  title: RNode;
  /** True while the card's trailer is not playing. */
  resting: readonly Test[];
}

/** The trailer goes over the picture and its washes, and under the skin's badges and progress. */
function withPreview(frame: RBox, preview: RNode): RBox {
  const at = frame.children.findIndex(child => contains(child, isArt));
  const inner = frame.children[at];
  // The picture may sit in an inner frame that carries the border and corners.
  if (inner?.kind === 'box' && literal(inner.base.style['overflow-x']) === 'hidden') {
    const next = withPreview(inner, preview);
    return { ...frame, children: frame.children.map((child, i) => i === at ? next : child) };
  }
  const under = frame.children.filter((child, i) => i <= at || contains(child, isArt) || washes(child));
  return { ...frame, children: [...under, preview, ...frame.children.filter(child => !under.includes(child))] };
}

const isName = (node: RNode) => node.kind === 'text' && typeof node.text === 'object'
  && node.text.parts.length === 1 && node.text.parts[0] === VOCABULARY['card.name'];

/** The name is the last thing in the trailer's own frame, so no skin's paint dims it. A skin that
 * writes the name on the artwork itself keeps that for the card at rest. */
function withTitle(node: RNode, title: RNode, resting: readonly Test[]): RNode {
  if (node.kind !== 'box') return node;
  if (node.children.some(isPreview)) {
    return { ...node, children: [...node.children.map(child => contains(child, isName) ? { ...child, when: [...child.when, ...resting] } : child), title] };
  }
  const children = node.children.map(child => withTitle(child, title, resting));
  return children.some((child, i) => child !== node.children[i]) ? { ...node, children } : node;
}

/** Every skin's Home cards can play a trailer: a document that places no `cardPreview` in its row
 * cards gets one in their picture. */
export function withTrailerCards(home: RNode, { preview, title, resting }: TrailerParts): RNode {
  const card = (node: RNode): RNode => {
    if (node.kind !== 'box') return node;
    if (node.cardFrame) {
      if (isDoor(node)) return node;
      const [width, height] = literal(node.base.style['aspect-ratio']).split('/').map(Number);
      return width && height ? select(withPreview(node, preview(String(height / width)))) : node;
    }
    const children = node.children.map(card);
    return children.some((child, i) => child !== node.children[i]) ? select({ ...node, children }) : node;
  };
  // The trailer follows the hover and focus of the control that opens the title.
  const select = (node: RBox): RBox => node.press?.action === 'select' ? { ...node, group: true } : node;
  const walk = (node: RNode): RNode => {
    if (node.kind === 'repeat') {
      const item = node.over !== 'row.items' ? walk(node.item)
        : withTitle(contains(node.item, isPreview) ? node.item : card(node.item), title, resting);
      return item === node.item ? node : { ...node, item };
    }
    if (node.kind !== 'box') return node;
    const children = node.children.map(walk);
    return children.some((child, i) => child !== node.children[i]) ? { ...node, children } : node;
  };
  return walk(home);
}

export interface TrailerCard {
  /** The boxes from the card down to the one that holds the trailer. */
  path: readonly RBox[];
  /** The box whose shape is the picture's. */
  artwork: RBox;
  artHeightPerWidth: number;
}

const known = new WeakMap<RNode, TrailerCard | null>();
const seated = new WeakSet<RNode>();
/** Whether a box is part of a card that can widen, so only those read the card's layout. */
export const onTrailerCard = (node: RNode) => seated.has(node);

/** The card that widens for its trailer: the box with a width of its own around the picture. */
export function trailerCard(node: RBox): TrailerCard | null {
  const cached = known.get(node);
  if (cached !== undefined) return cached;
  const width = literal(node.base.style.width);
  let found: TrailerCard | null = null;
  if (width && width !== 'auto' && !width.includes('%')) {
    const path: RBox[] = [];
    const walk = (box: RBox): RNode | undefined => {
      path.push(box);
      for (const child of box.children) {
        const preview = isPreview(child) ? child : child.kind === 'box' ? walk(child) : undefined;
        if (preview) return preview;
      }
      path.pop();
      return undefined;
    };
    const preview = walk(node);
    const artHeightPerWidth = preview?.kind === 'widget' ? Number(preview.params.artHeightPerWidth) : 0;
    if (artHeightPerWidth > 0 && path.length > 1) {
      found = { path, artwork: path.findLast(box => box.cardFrame) ?? path.at(-1)!, artHeightPerWidth };
      for (const box of path) seated.add(box);
    }
  }
  known.set(node, found);
  return found;
}
