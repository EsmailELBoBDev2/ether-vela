import { useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { StyleSheet, Text, View, useWindowDimensions, type TextStyle } from 'react-native';
import { fitTitle, fitWordmark, HERO_TEXT_SCALE_LIMIT, LARGE_CARD_TEXT_SCALE, MENU_HEADING_TEXT_SCALE_LIMIT, menuHeadingScale, TITLE_SCALE_FLOOR, titleGraphemes, titleWords } from './title-text';

type FitProps = {
  value: string;
  kind: 'hero' | 'card' | 'menuHeading' | 'wordmark';
  type: TextStyle;
  fontRevision?: number;
  height?: number;
  maxLines?: number;
  frame: ReactNode;
  wrap(content: ReactNode): ReactNode;
  render(props: Partial<ComponentProps<typeof Text>>, value: string): ReactNode;
};

export function FittedTitle({ value, kind, type, fontRevision, height, maxLines, frame, wrap, render }: FitProps) {
  const { fontScale } = useWindowDimensions();
  if (!value.trim() || (kind === 'card' && fontScale < LARGE_CARD_TEXT_SCALE)) return frame;
  const ceiling = kind === 'hero' || kind === 'wordmark' ? HERO_TEXT_SCALE_LIMIT : kind === 'menuHeading' ? MENU_HEADING_TEXT_SCALE_LIMIT : Infinity;
  const scale = Math.min(fontScale, ceiling);
  const fontSize = (type.fontSize ?? 14) * scale;
  const letterSpacing = type.letterSpacing === undefined ? undefined : type.letterSpacing * scale;
  const lineHeight = Math.max(fontSize * (kind === 'menuHeading' ? 1.25 : 1.1), (type.lineHeight ?? 0) * scale);
  const metrics = { fontFamily: type.fontFamily, fontStyle: type.fontStyle, fontWeight: type.fontWeight,
    fontVariant: type.fontVariant, textTransform: type.textTransform, fontSize, letterSpacing };
  const naturalLines = kind === 'hero' || kind === 'wordmark' ? 2 : kind === 'card' ? 3 : undefined;
  const lines = naturalLines === undefined ? undefined : Math.min(naturalLines, maxLines ?? naturalLines);
  return wrap(<MeasuredTitle key={JSON.stringify([value, metrics, fontRevision])} value={value} metrics={metrics} lineHeight={lineHeight}
    lines={lines}
    wordmark={kind === 'wordmark'} height={fontScale >= LARGE_CARD_TEXT_SCALE ? height : undefined} ceiling={ceiling} render={render} />);
}

function MeasuredTitle({ value, metrics, lineHeight, lines, wordmark, height, ceiling, render }: {
  value: string; metrics: TextStyle & { fontSize: number }; lineHeight: number; lines?: number; height?: number;
  wordmark: boolean; ceiling: number; render: FitProps['render'];
}) {
  const [width, setWidth] = useState(0);
  const [sizes, setSizes] = useState<Record<string, number>>({});
  const { words, adjoining } = useMemo(() => wordmark ? { words: value.trim().split(/\s+/u), adjoining: undefined } : titleWords(value), [value, wordmark]);
  const room = Math.max(1, width - 1);
  const firstWord = words[0]!;
  const needsCharacters = lines !== undefined && width > 0 && sizes[firstWord]! * TITLE_SCALE_FLOOR > room;
  const characters = useMemo(() => needsCharacters ? titleGraphemes(firstWord) : [], [firstWord, needsCharacters]);
  const tokens = useMemo(() => [...new Set(lines === undefined ? words : [...words, ...characters, '0 0', '00', '…'])], [words, characters, lines]);
  const measured = tokens.every(token => Object.hasOwn(sizes, token));
  const fit = lines !== undefined && measured && width > 0 ? (wordmark ? fitWordmark : fitTitle)({ words, adjoining, widths: words.map(word => sizes[word]!),
    firstWordWidths: needsCharacters ? characters.map(character => sizes[character]!) : undefined,
    space: Math.max(0, sizes['0 0']! - sizes['00']!), ellipsis: sizes['…']!, width: room,
    lines, lineHeight, height }) : undefined;
  const scale = lines === undefined && measured && width > 0 ? menuHeadingScale(room, words.map(word => sizes[word]!)) : fit?.scale ?? 1;
  const style: TextStyle = { fontSize: metrics.fontSize * scale, lineHeight: lineHeight * scale,
    letterSpacing: metrics.letterSpacing === undefined ? undefined : metrics.letterSpacing * scale };
  return (
    <>
      {/* Keep intrinsic width tied to the original title, even when the fitted text shrinks or wraps. */}
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
        style={{ height: 0, overflow: 'hidden', opacity: 0 }}>
        <Text allowFontScaling={false} style={metrics}>{value}</Text>
      </View>
      {render({ allowFontScaling: false, maxFontSizeMultiplier: Number.isFinite(ceiling) ? ceiling : undefined,
        style, numberOfLines: wordmark && !fit?.text.includes('\n') ? 1 : lines,
        ellipsizeMode: lines ? 'tail' : undefined, accessibilityLabel: value }, fit?.text ?? value)}
      <View onLayout={event => setWidth(event.nativeEvent.layout.width)}
        pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" aria-hidden
        style={[StyleSheet.absoluteFill, { overflow: 'hidden', opacity: 0 }]}>
        {!measured && <View style={{ position: 'absolute', left: 0, top: 0, width: 10000, alignItems: 'flex-start' }}>
          {tokens.map(token => <Text key={token} allowFontScaling={false} style={metrics} onLayout={event => {
            const measuredWidth = event.nativeEvent.layout.width;
            setSizes(current => current[token] === measuredWidth ? current : { ...current, [token]: measuredWidth });
          }}>{token}</Text>)}
        </View>}
      </View>
    </>
  );
}
