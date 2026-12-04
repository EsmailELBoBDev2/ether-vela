// The appearance picker (the documents' `openPicker` action): every built-in skin document by
// its name, tagline, preview and swatches. Choosing one applies it at once and is remembered on
// this device. It is the app's own chrome, drawn the same under every document.
import { FocusPressable as Pressable } from '@vela/skin/src/focus';
import { Image, type ImageSource } from 'expo-image';
import { useEffect, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  BackHandler,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import type { SkinDocument } from '@vela/protocol/skin';
import { msg } from '@vela/core';
import { useFocusClaim } from '@vela/skin/src/widgets/common/focus-claim';

interface Props {
  documents: SkinDocument[];
  current: number;
  locked?: boolean;
  image(path: string): ImageSource | number | undefined;
  branding?: { name?: string; wordmark?: { url: string; dark?: string } };
  onPick(index: number): void;
  onClose(): void;
}

export function AppearancePicker({ documents, current, locked, image, branding, onPick, onClose }: Props) {
  const { width } = useWindowDimensions();
  // Over the whole window (outside the screens, which pad by the safe area): clear of it too.
  const insets = useSafeAreaInsets();
  const small = width - insets.left - insets.right < 640;

  useEffect(() => {
    // Web has no hardware Back (react-native-web logs an error for BackHandler): Escape closes.
    if (Platform.OS !== 'web') {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => { onClose(); return true; });
      return () => sub.remove();
    }
    if (typeof window === 'undefined') return;
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  // The card that takes focus (the current one, first) scrolls into view: a TV focus engine
  // focuses an offscreen card without moving the grid, which would leave no focus on screen.
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const view = useRef({ y: 0, height: 0 });
  const cards = useRef<Record<number, { y: number; height: number }>>({});
  // Focus can arrive before layout: keep the request until both sizes are known.
  const pending = useRef<number | undefined>(undefined);
  const reveal = (index: number) => {
    const card = cards.current[index];
    const { y, height } = view.current;
    pending.current = !card || !height ? index : undefined;
    if (pending.current !== undefined || !card) return;
    if (card.y < y) scroller.current?.scrollTo({ y: Math.max(0, card.y - GRID_PADDING), animated: false });
    else if (card.y + card.height > y + height) scroller.current?.scrollTo({ y: card.y + card.height - height + GRID_PADDING, animated: false });
  };

  return (
    <View style={[styles.scrim, { paddingTop: insets.top, paddingRight: insets.right, paddingBottom: insets.bottom, paddingLeft: insets.left }]} accessibilityViewIsModal>
      <View style={[styles.panel, small && styles.panelSmall]}>
        <View style={styles.header}>
          <Text style={styles.title} accessibilityRole="header" aria-level={2}>{msg('ui.appearance')}</Text>
          <Choice style={styles.close} focusedStyle={styles.closeFocused} label={msg('ui.close')} onPress={onClose}>
            <Text style={styles.closeText}>✕</Text>
          </Choice>
        </View>
        {locked ? <Text style={styles.tagline}>Appearance is set by the server owner.</Text> : null}
        <ScrollView ref={scroller} contentContainerStyle={styles.grid} scrollEventThrottle={16}
          onLayout={event => { view.current.height = event.nativeEvent.layout.height; if (pending.current !== undefined) reveal(pending.current); }}
          onScroll={event => { view.current.y = event.nativeEvent.contentOffset.y; }}>
          {documents.map((doc, index) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              preview={doc.preview ? image(doc.preview) : undefined}
              branding={branding}
              selected={index === current}
              disabled={locked}
              small={small}
              onPress={() => { if (!locked) onPick(index); }}
              onLayout={layout => { cards.current[index] = layout; if (pending.current === index) reveal(index); }}
              onFocus={() => reveal(index)}
            />
          ))}
        </ScrollView>
      </View>
    </View>
  );
}

interface DocumentCardProps {
  doc: SkinDocument;
  preview: ImageSource | number | undefined;
  branding?: Props['branding'];
  selected: boolean;
  disabled?: boolean;
  small: boolean;
  onPress(): void;
  onLayout(layout: { y: number; height: number }): void;
  onFocus(): void;
}

/** One document: its preview, name, tagline and up to six swatches. */
function DocumentCard({ doc, preview, branding, selected, disabled, small, onPress, onLayout, onFocus }: DocumentCardProps) {
  const ownerMark = branding?.wordmark?.dark || branding?.wordmark?.url;
  return (
    <Choice
      label={doc.name}
      selected={selected}
      disabled={disabled}
      preferred={selected}
      onPress={onPress}
      onLayout={onLayout}
      onFocus={onFocus}
      style={[styles.card, small && styles.cardSmall, selected && styles.cardSelected]}
      focusedStyle={styles.cardFocused}
    >
      <View style={styles.preview}>
        {preview ? <Image source={preview} style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
        {ownerMark ? <View style={styles.previewBrand}><Image source={{ uri: ownerMark }} style={styles.previewWordmark} contentFit="contain" /></View>
          : branding?.name ? <View style={styles.previewBrand}><Text style={styles.previewName} numberOfLines={1}>{branding.name}</Text></View> : null}
      </View>
      <View style={styles.meta}>
        <Text style={styles.name} numberOfLines={1}>{doc.name}</Text>
        {doc.tagline ? <Text style={styles.tagline} numberOfLines={2}>{doc.tagline}</Text> : null}
        <View style={styles.swatches}>
          {doc.swatches.slice(0, 6).map((colour, i) => (
            <View key={i} style={[styles.swatch, { backgroundColor: colour }]} />
          ))}
        </View>
      </View>
    </Choice>
  );
}

interface ChoiceProps {
  label: string;
  selected?: boolean;
  disabled?: boolean;
  /** Takes the TV focus engine's first focus. */
  preferred?: boolean;
  onPress(): void;
  onLayout?(layout: { y: number; height: number }): void;
  onFocus?(): void;
  style: StyleProp<ViewStyle>;
  focusedStyle: ViewStyle;
  children: ReactNode;
}

/** A focusable choice: keyboard, pointer and the TV focus engine show the same focus look. */
function Choice({ label, selected, disabled, preferred, onPress, onLayout, onFocus, style, focusedStyle, children }: ChoiceProps) {
  const claim = useFocusClaim(preferred);
  const [focused, setFocused] = useState(false);
  // A pointer press focuses its target (on pointer down, before the press starts). Scrolling it into
  // view then would move the card from under the pointer and cancel the press, so only keyboard and
  // TV focus reveal it.
  const pressing = useRef(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected, disabled }}
      disabled={disabled}
      hasTVPreferredFocus={claim}
      onPress={onPress}
      onLayout={onLayout ? event => onLayout(event.nativeEvent.layout) : undefined}
      onPointerDown={() => { pressing.current = true; }}
      onPointerUp={() => { pressing.current = false; }}
      onPointerCancel={() => { pressing.current = false; }}
      onFocus={() => { setFocused(true); if (!pressing.current) onFocus?.(); }}
      onBlur={() => setFocused(false)}
      onHoverIn={() => setFocused(true)}
      onHoverOut={() => setFocused(false)}
      style={[style, focused && focusedStyle]}
    >
      {children}
    </Pressable>
  );
}

const GRID_PADDING = 10;

const styles = StyleSheet.create({
  scrim: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(5, 6, 8, 0.86)', alignItems: 'center', justifyContent: 'center', zIndex: 100 },
  panel: { width: '88%', maxWidth: 1480, maxHeight: '88%', borderRadius: 28, backgroundColor: '#12151a', borderWidth: 1, borderColor: '#ffffff1f', padding: 32, gap: 24 },
  panelSmall: { width: '94%', padding: 18, borderRadius: 22 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  title: { color: '#f5f1e9', fontSize: 28, fontWeight: '600' },
  close: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: '#ffffff12' },
  closeFocused: { backgroundColor: '#ffffff33' },
  closeText: { color: '#f5f1e9', fontSize: 18 },
  // A focused card grows by 4% about its centre; the padding keeps its outline inside the scroll area.
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 20, padding: GRID_PADDING },
  card: { width: 300, borderRadius: 18, backgroundColor: '#1b1f26', borderWidth: 2, borderColor: 'transparent', overflow: 'hidden' },
  cardSmall: { width: '100%' },
  cardSelected: { borderColor: '#dcb998' },
  cardFocused: { borderColor: '#f5f1e9', transform: [{ scale: 1.04 }] },
  preview: { aspectRatio: 16 / 9, backgroundColor: '#0b0d10' },
  previewBrand: { position: 'absolute', left: 8, top: 8, minWidth: 76, maxWidth: 150, height: 34, paddingHorizontal: 8, borderRadius: 7, backgroundColor: '#090b0ee6', alignItems: 'center', justifyContent: 'center' },
  previewWordmark: { width: 128, height: 24 },
  previewName: { maxWidth: 132, color: '#f5f1e9', fontSize: 13, fontWeight: '700' },
  meta: { padding: 16, gap: 6 },
  name: { color: '#f5f1e9', fontSize: 18, fontWeight: '600' },
  tagline: { color: '#b6b8bb', fontSize: 14, lineHeight: 19 },
  swatches: { flexDirection: 'row', gap: 6, marginTop: 6 },
  swatch: { width: 16, height: 16, borderRadius: 8, borderWidth: 1, borderColor: '#ffffff33' },
});
