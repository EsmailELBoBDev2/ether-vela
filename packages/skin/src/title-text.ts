import type { Template } from './resolve';
import { accessor } from './vocabulary';

// At the hero's scale ceiling, the minimum is still its authored display size.
export const TITLE_SCALE_FLOOR = 2 / 3;
export const HERO_TEXT_SCALE_LIMIT = 1.5;
export const LARGE_CARD_TEXT_SCALE = 1.5;
export const MENU_HEADING_TEXT_SCALE_LIMIT = 1.5;

/** A menu heading can take more lines. Reduce its size only for a word wider than the panel. */
export function menuHeadingScale(width: number, wordWidths: readonly number[]): number {
  return Math.min(1, width / Math.max(1, ...wordWidths));
}

/** Limit supporting copy in compact heroes while preserving its system text scale. */
export function compactHeroText(binding: Template): { lines?: number; badge?: true } | undefined {
  if (typeof binding === 'string') return;
  const has = (key: string) => {
    const read = accessor(key);
    return read !== undefined && binding.parts.includes(read);
  };
  if (has('hero.summary')) return { lines: 1 };
  if (has('hero.facts') || has('hero.factsLine')) return { lines: 2 };
  if (has('heroAct.reasonLabel')) return { badge: true };
}

export function titleTextKind(value: string, role?: string, level?: number, pageTitle?: string, gridAlias?: string): 'hero' | 'card' | undefined {
  if (value === '{hero.name}' || value === '{detail.name}' || (role === 'heading'
    && (level === 1 || value === '{tile.now}' || value === '{tile.channelName}')) || (pageTitle && value === pageTitle)) return 'hero';
  if (value === '{card.name}' || (gridAlias && (value === `{${gridAlias}.title}` || value === `{${gridAlias}.name}`))) return 'card';
}

export function titleGridColumns(columns: number, textScale: number, width: number, gap: number): number {
  if (textScale < LARGE_CARD_TEXT_SCALE) return columns;
  // At accessibility sizes a fixed column count can still leave each caption narrower than a word.
  const minimum = 80 * textScale;
  const available = Math.floor((width + gap) / (minimum + gap));
  return Math.max(1, Math.min(columns - 1, available));
}

interface TitleFit {
  words: readonly string[];
  widths: readonly number[];
  adjoining?: readonly boolean[];
  firstWordWidths?: readonly number[];
  space: number;
  ellipsis: number;
  width: number;
  lines: number;
  lineHeight: number;
  height?: number;
}

const eastAsian = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const closingPunctuation = /^\p{P}+$/u;

export function titleGraphemes(word: string): string[] {
  return typeof Intl.Segmenter === 'function'
    ? Array.from(new Intl.Segmenter().segment(word), part => part.segment)
    : Array.from(word);
}

/** CJK titles can break at word boundaries without inserting spaces into the title. */
export function titleWords(value: string) {
  const segmenter = eastAsian.test(value) && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'word' }) : undefined;
  const words: string[] = [];
  const adjoining: boolean[] = [];
  for (const word of value.trim().split(/\s+/u)) {
    const pieces = segmenter && eastAsian.test(word) ? Array.from(segmenter.segment(word), part => part.segment) : [word];
    for (const [index, piece] of pieces.entries()) {
      if (index && closingPunctuation.test(piece)) words[words.length - 1] += piece;
      else {
        words.push(piece);
        adjoining.push(index > 0);
      }
    }
  }
  return { words, adjoining };
}

/** Fit whole words at the requested size, then try smaller sizes up to the common floor. */
export function fitTitle({ words, widths, adjoining, firstWordWidths, space, ellipsis, width, lines, lineHeight, height = Infinity }: TitleFit) {
  const title = { words, widths, adjoining };
  // Pass the tokens explicitly because the web minifier can miscompile a shadowed default argument.
  const arrange = ({ words, widths, adjoining }: typeof title, scale: number, truncate: boolean) => {
    if (height < lineHeight * scale && !truncate) return undefined;
    const room = width / scale;
    const limit = Math.max(1, Math.min(lines, Math.floor(height / (lineHeight * scale))));
    const rows: number[][] = [[]];
    const join = (row: number[]) => row.map((index, position) =>
      `${position && !adjoining?.[index] ? ' ' : ''}${words[index]!}`).join('');
    let used = 0;
    for (let index = 0; index < words.length; index += 1) {
      const wordWidth = widths[index]!;
      if (wordWidth > room) break;
      const gap = adjoining?.[index] ? 0 : space;
      let row = rows[rows.length - 1]!;
      if (row.length && used + gap + wordWidth > room) {
        if (rows.length === limit) break;
        row = [];
        rows.push(row);
        used = 0;
      }
      used += row.length ? gap + wordWidth : wordWidth;
      row.push(index);
    }
    const visible = rows.reduce((count, row) => count + row.length, 0);
    if (visible === words.length) return rows.map(join).join('\n');
    if (!truncate) return undefined;
    const last = rows[rows.length - 1]!;
    while (last.length && used + ellipsis > room) {
      const index = last.pop()!;
      used -= widths[index]! + (last.length && !adjoining?.[index] ? space : 0);
    }
    return rows.map(join).join('\n') + '…';
  };

  const atSize = arrange(title, 1, false);
  if (atSize !== undefined) return { text: atSize, scale: 1 };
  let text = arrange(title, TITLE_SCALE_FLOOR, false);
  if (text === undefined) {
    if (widths[0]! * TITLE_SCALE_FLOOR > width) {
      // Keep word boundaries unless the first word would leave only an ellipsis.
      const characters = titleGraphemes(words[0]!);
      const characterWidths = firstWordWidths ?? characters.map(() => widths[0]! / characters.length);
      const parts = {
        words: [...characters, ...words.slice(1)],
        widths: [...characterWidths, ...widths.slice(1)],
        adjoining: [...characters.map((_, index) => index > 0), ...(adjoining?.slice(1) ?? [])],
      };
      return { text: arrange(parts, TITLE_SCALE_FLOOR, true)!, scale: TITLE_SCALE_FLOOR };
    }
    return { text: arrange(title, TITLE_SCALE_FLOOR, true)!, scale: TITLE_SCALE_FLOOR };
  }
  let low = TITLE_SCALE_FLOOR;
  let high = 1;
  for (let step = 0; step < 6; step += 1) {
    const scale = (high + low) / 2;
    const candidate = arrange(title, scale, false);
    if (candidate === undefined) high = scale;
    else {
      text = candidate;
      low = scale;
    }
  }
  return { text, scale: low };
}

/** Use a single line through the font floor before trying a line break at a space. */
export function fitWordmark(options: Omit<TitleFit, 'lines' | 'adjoining'>) {
  const single = fitTitle({ ...options, lines: 1 });
  if (single.text === options.words.join(' ') || options.widths[0]! * TITLE_SCALE_FLOOR > options.width) return single;
  return fitTitle({ ...options, lines: 2 });
}
