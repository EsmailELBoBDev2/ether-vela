import type { Css } from './translate';
import { documentScale, fontSizeOf, type Viewport } from './css';
import { inheritRows } from './inherit-rows';

export interface InheritedText { rows: Css; fontSize: number; maxFontSizeMultiplier?: number }

/** The text in force above every box, before any size is stated: 16 CSS px. */
export const ROOT_TEXT: InheritedText = { rows: {}, fontSize: 16 };
const roots = new Map<number, InheritedText>();
/** Those 16 px in points here. A TV's canvas and Interface size decide it, as for a stated size:
 * a fixed 20 points was twice the size on Android TV's 960-point canvas. */
function rootText(viewport: Viewport): InheritedText {
  const scale = documentScale(viewport);
  let text = roots.get(scale);
  if (!text) roots.set(scale, text = { ...ROOT_TEXT, fontSize: ROOT_TEXT.fontSize * scale });
  return text;
}

// Every box provides the text it passes on as a context value. A fresh object on each draw made
// every box below redraw whenever any box above did (a shell draw redrew every retained section),
// so equal text from the same parent is the same object.
const memo = new WeakMap<object, Map<string, InheritedText>>();
const MEMO_LIMIT = 64;

/** Inherited sizes are already in native points; reparsing them as CSS px scales them twice. */
export function inheritText(parent: InheritedText, inherited: Css, viewport: Viewport, navigation = false): InheritedText {
  if (parent === ROOT_TEXT) parent = rootText(viewport);
  const keys = Object.keys(inherited);
  // Navigation has fixed geometry, including its selection indicator. Page text keeps the system scale.
  const maxFontSizeMultiplier = navigation ? 1 : parent.maxFontSizeMultiplier;
  if (!keys.length && maxFontSizeMultiplier === parent.maxFontSizeMultiplier) return parent;
  let known = memo.get(parent);
  if (!known) memo.set(parent, known = new Map());
  const rawSize = inherited['font-size'];
  const fontSize = fontSizeOf(!rawSize || rawSize.trim().toLowerCase() === 'inherit'
    ? parent.rows['font-size'] : rawSize, parent.fontSize, { viewport, fontSize: parent.fontSize, axis: 'x' });
  let key = `${fontSize}|${maxFontSizeMultiplier ?? ''}`;
  for (const row of keys.sort()) key += `|${row}:${inherited[row]}`;
  const held = known.get(key);
  if (held) return held;
  const rows = inheritRows(parent.rows, inherited);
  const text = { rows: { ...rows, 'font-size': String(fontSize) }, fontSize, maxFontSizeMultiplier };
  if (known.size >= MEMO_LIMIT) known.clear();
  known.set(key, text);
  return text;
}
