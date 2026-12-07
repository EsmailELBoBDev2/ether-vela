import type { TextStyle } from 'react-native';

// Keep an auto basis so the editor can measure its text in an auto-height frame.
export const fillFieldFrame = { flexGrow: 1, flexShrink: 1, alignSelf: 'stretch', minWidth: 0, justifyContent: 'center' } as const;
export const fillFieldEditor = { flexGrow: 1, flexShrink: 1, alignSelf: 'stretch', minWidth: 0, padding: 0 } as const;

/** The opener paints the box. The native child measures and draws the text. */
export function splitFieldStyle(style?: Readonly<Partial<TextStyle>> | null) {
  const {
    color, fontFamily, fontSize, fontStyle, fontVariant, fontWeight, letterSpacing,
    lineHeight, textAlign, textAlignVertical, textDecorationColor, textDecorationLine,
    textDecorationStyle, textShadowColor, textShadowOffset, textShadowRadius,
    textTransform, includeFontPadding, writingDirection, verticalAlign, ...box
  } = style ?? {};
  return {
    box,
    text: {
      color, fontFamily, fontSize, fontStyle, fontVariant, fontWeight, letterSpacing,
      lineHeight, textAlign, textAlignVertical, textDecorationColor, textDecorationLine,
      textDecorationStyle, textShadowColor, textShadowOffset, textShadowRadius,
      textTransform, includeFontPadding, writingDirection, verticalAlign,
    },
  };
}
