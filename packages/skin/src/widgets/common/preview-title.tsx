// The film's name over its trailer: the picture has taken the poster's place, and the poster was
// where the name could be read. The title's own transparent logo, else its name in the skin's type.
import { useContext, useEffect, useRef, useState } from 'react';
import { Image } from 'expo-image';
import { StyleSheet, Text } from 'react-native';
import Animated from 'react-native-reanimated';
import { measure, useHost, type WidgetProps } from '../../host';
import { resolveUi } from '../../resolve/ui';
import { VOCABULARY, type Ctx } from '../../vocabulary';
import { textStyle } from '../../translate';
import { CARD_FADE_OUT_MS, CardPreviewLayout, titleFade } from './preview';

/** Sizes for a card's picture height, so the name keeps its share of the card on every screen. */
export function previewTitleLayout(artworkHeight: number, hasProgress: boolean) {
  const inset = Math.max(10, artworkHeight * 0.065);
  return {
    left: inset,
    // A card's progress bar keeps the bottom edge.
    bottom: inset + (hasProgress ? Math.max(8, artworkHeight * 0.05) : 0),
    logoHeight: artworkHeight * 0.24,
    fontSize: Math.max(15, artworkHeight * 0.095),
  };
}

/** Shown while the card is wide, and gone from the tree at rest. */
export function CardPreviewTitle({ ctx }: WidgetProps) {
  const layout = useContext(CardPreviewLayout);
  const expanded = !!layout?.expanded;
  const [mounted, setMounted] = useState(false);
  // Laid out for the wide card from the start and until it is gone, so the name never reflows as the card moves.
  const width = useRef(0);
  if (layout && expanded) width.current = layout.width;
  useEffect(() => {
    if (expanded) return setMounted(true);
    const timeout = setTimeout(() => setMounted(false), CARD_FADE_OUT_MS);
    return () => clearTimeout(timeout);
  }, [expanded]);
  return layout && mounted ? <Title ctx={ctx} artworkHeight={layout.artworkHeight} width={width.current} shown={expanded} /> : null;
}

function Title({ ctx, artworkHeight, width, shown }: { ctx: Ctx; artworkHeight: number; width: number; shown: boolean }) {
  const host = useHost();
  const { env } = host;
  const [failed, setFailed] = useState('');
  const [entered, setEntered] = useState(false);
  useEffect(() => setEntered(true), []);
  const logo = VOCABULARY['card.logo']!(ctx, env);
  const name = VOCABULARY['card.name']!(ctx, env);
  if (!logo && !name) return null;
  const { left, bottom, logoHeight, fontSize } = previewTitleLayout(artworkHeight, VOCABULARY['card.hasProgress']!(ctx, env) === 'true');
  const ui = resolveUi(host.doc.document.ui);
  const fade = titleFade(shown && entered);
  return (
    <Animated.View testID="card-preview-title" pointerEvents="none" style={[styles.place, { width }, fade]}>
      {logo && failed !== logo
        ? <Image testID="card-preview-logo" source={host.image(logo)} contentFit="contain" contentPosition="left bottom"
          onError={() => setFailed(logo)} accessible={false}
          style={{ position: 'absolute', left, bottom, height: logoHeight, width: '46%' }} />
        : <Text accessible={false} numberOfLines={2} style={[
          textStyle({ 'font-family': String(ui.fontDisplay), 'font-weight': '700', color: '#ffffff' }, measure(host.viewport, fontSize)).style,
          { position: 'absolute', left, bottom, right: left, fontSize, lineHeight: fontSize * 1.15 }]}>{name}</Text>}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  place: { position: 'absolute', top: 0, bottom: 0, left: 0 },
});
