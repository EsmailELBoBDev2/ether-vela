import { textWidth } from '../../blocks/table-fit';

/** Lay out complete words so narrow native text columns never hyphenate or break a title. */
export function titleLines(title: string, width: number, preferredSize: number, limit: number, minimum = 7) {
  const words = title.trim().split(/\s+/u).filter(Boolean);
  // The ellipsis glyph is roughly an em in the title face.
  const measure = (text: string, size: number) => textWidth(text, size, true) * 1.06
    + (text.endsWith('…') ? size * 0.5 : 0);
  const longest = Math.max(1, ...words.map(word => measure(word, 1)));
  const fontSize = Math.min(preferredSize, Math.max(minimum, Math.floor(width / longest * 10) / 10));
  const fits = (text: string) => measure(text, fontSize) <= width;
  const lines: string[] = [];
  let line = '';
  let index = 0;
  for (; index < words.length; index++) {
    const word = words[index]!;
    const joined = line ? `${line} ${word}` : word;
    if (fits(joined)) {
      line = joined;
    } else {
      if (!line) break;
      lines.push(line);
      line = '';
      if (lines.length >= limit || !fits(word)) break;
      line = word;
    }
  }
  if (line) lines.push(line);
  if (index < words.length) {
    const last = lines.pop()?.split(' ') ?? [];
    if (last.length > 1 && lines.length + 2 <= limit && measure(`${last.join(' ')}…`, minimum) > width) {
      const tail = last.pop()!;
      lines.push(last.join(' '));
      last.splice(0, last.length, tail);
    }
    while (last.length && measure(`${last.join(' ')}…`, minimum) > width) last.pop();
    const truncated = `${last.join(' ')}…`;
    lines.push(truncated);
    return { lines, fontSize: Math.min(fontSize, Math.max(minimum, width / measure(truncated, 1))) };
  }
  return { lines, fontSize };
}
