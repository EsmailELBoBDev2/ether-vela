import { useObservedFlag } from '../../observed-flag';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ComponentType, type ReactNode } from 'react';
import { LinearGradient } from 'expo-linear-gradient';
import { Platform, StyleSheet, View, type HostInstance, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { useGroupState, useHost, type WidgetProps } from '../../host';
import { GROUP_FOCUS, GROUP_HOVER } from '../../group-look';
import { heroVisibility, type HeroVisibility } from './hero-visibility';
import type { RNode } from '../../resolve';
import { HERO_OFFSCREEN } from '../../hero-rotation';
import { useVisibility, type Reach } from './in-view';
import { cardPreviewing, heroPreviewing } from './preview-vocabulary';
import { heroPictureFrame } from './hero-picture';
import type { ActivePicture } from '@vela/protocol/types';

interface CardGrant { url: string; activePicture?: ActivePicture }
interface CardPicture { artworkHeight: number; maxWidth: number; activePicture?: ActivePicture }

export interface PreviewSource {
  /** The card preview playing now (`env.preview.cardId`). */
  card: CardGrant | null;
  pointerHover: boolean;
  focusNavigation: boolean;
  /** The hero preview playing now (`env.preview.heroId`). */
  hero: { url: string; activePicture?: ActivePicture } | null;
  /** Hover or focus came to (on) or left a previewable card. */
  intent(cardId: string, rowId: string, on: boolean): void;
  /** A hero's art came on screen (true) or left it, was hidden or unmounted (false). */
  heroVisible(heroId: string, visible: boolean): void;
  /** The hero's trailer ended or failed: the carousel may move on. */
  heroEnded?(heroId: string): void;
  /** Plays a preview URL, muted, filling its box; `onEnded` when it ends or fails. */
  Surface: ComponentType<{ url: string; card?: CardPicture; onEnded?: () => void; onAspectChange?: (aspect: number) => void; onVideoAspect?: (aspect: number) => void; leaving?: boolean; leaveDelay?: number }>;
}

export const PreviewContext = createContext<PreviewSource | null>(null);

export function PreviewProvider({ value, children }: { value: PreviewSource; children: ReactNode }) {
  return <PreviewContext.Provider value={value}>{children}</PreviewContext.Provider>;
}

export const CARD_RESIZE_MS = 420;
export const CARD_FADE_OUT_MS = 250;

/** The film's name and the ground behind it come and go together. */
export const titleFade = (shown: boolean) => ({ opacity: shown ? 1 : 0, transitionProperty: ['opacity'],
  transitionTimingFunction: ['ease-out'], transitionDuration: [shown ? 300 : CARD_FADE_OUT_MS] }) as ViewStyle;

export const CardPreviewLayout = createContext<{
  artworkHeight: number;
  /** The width the card is at or on its way to. */
  width: number;
  maxWidth: number;
  artwork: RNode;
  /** The boxes from the card down to the trailer. */
  path: readonly RNode[];
  /** The card is wider than its poster now, for the trailer's picture. */
  expanded: boolean;
  expand(aspect: number): void;
} | null>(null);

function Playing({ Surface, ...props }: { Surface: PreviewSource['Surface'] } & React.ComponentProps<PreviewSource['Surface']>) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none" accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants">
      <Surface {...props} />
    </View>
  );
}

export function CardPreview({ ctx }: WidgetProps) {
  const { env } = useHost();
  const source = useContext(PreviewContext);
  const layout = useContext(CardPreviewLayout);
  const cardId = ctx.card?.id ?? '';
  const rowId = ctx.row?.id ?? '';
  const previewable = !!(source?.pointerHover || source?.focusNavigation)
    && cardId !== '' && ctx.row?.previewOnFocus === true;
  const group = useGroupState(previewable
    ? (source?.focusNavigation ? GROUP_FOCUS : 0) | (source?.pointerHover ? GROUP_HOVER : 0)
    : 0);
  const active = !!group && ((source?.pointerHover && group.hover) || (source?.focusNavigation && group.focus));
  const intent = source?.intent;
  useEffect(() => {
    if (!active || !intent) return;
    intent(cardId, rowId, true);
    return () => intent(cardId, rowId, false);
  }, [active, intent, cardId, rowId]);

  const grant = source && active && cardPreviewing(env, cardId, rowId) ? source.card : null;
  const [ended, setEnded] = useState('');
  const [retained, setRetained] = useState<CardGrant | null>(null);
  const expanded = useRef(false);
  const leaveDelay = useRef(0);
  const playing = grant?.url !== ended ? grant : null;
  const expand = layout?.expand;
  useEffect(() => {
    if (playing) {
      setRetained(playing);
      leaveDelay.current = 0;
      return;
    }
    if (!retained) return;
    const delay = leaveDelay.current = expanded.current ? CARD_RESIZE_MS : 0;
    expanded.current = false;
    expand?.(0);
    const timeout = setTimeout(() => setRetained(null), delay + CARD_FADE_OUT_MS);
    return () => clearTimeout(timeout);
  }, [playing, retained, expand]);

  const shown = playing || retained;
  if (!source || !shown) return null;
  const surface = <Playing key={shown.url} Surface={source.Surface} url={shown.url}
    card={layout ? { artworkHeight: layout.artworkHeight, maxWidth: layout.maxWidth, activePicture: shown.activePicture } : undefined}
    leaving={!playing} leaveDelay={expanded.current ? CARD_RESIZE_MS : leaveDelay.current} onEnded={() => { if (playing) setEnded(playing.url); }}
    onAspectChange={aspect => {
      if (!playing || !expand) return;
      expanded.current = aspect > 0;
      expand(aspect);
    }} />;
  // The name's ground: over the film, and under the card's own badges and progress.
  return <>
    {surface}
    {layout ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, titleFade(!!playing && layout.expanded)]}>
      <LinearGradient pointerEvents="none" colors={['rgba(0, 0, 0, 0)', 'rgba(0, 0, 0, 0.72)']} style={styles.ground} />
    </Animated.View> : null}
  </>;
}

const styles = StyleSheet.create({ ground: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '52%' } });

export function HeroPreview({ ctx }: WidgetProps) {
  const host = useHost();
  const { env } = host;
  const source = useContext(PreviewContext);
  const heroId = ctx.hero?.id ?? '';
  const box = useRef<HostInstance>(null);
  const report = useRef(source?.heroVisible);
  report.current = source?.heroVisible;
  const shown = useRef<HeroVisibility | null>(null);
  shown.current ??= heroVisibility((id, visible) => report.current?.(id, visible));
  // On TV the hero holds its title while it is wholly off the screen (HERO_OFFSCREEN).
  const reportOffscreen = useObservedFlag(host.setFlag, HERO_OFFSCREEN, Platform.isTV);
  useVisibility(box, ON_SCREEN, visible => { shown.current?.visible(visible); reportOffscreen(!visible); });
  // On TV this widget stays as the carousel rotates: its hero changes while its box stays in view.
  useEffect(() => { shown.current?.hero(heroId); }, [heroId]);
  useEffect(() => () => shown.current?.hero(''), []);
  const playing = source && heroId !== '' && heroPreviewing(env, heroId) ? source.hero : null;
  const heroEnded = source?.heroEnded;
  const ended = useCallback(() => heroEnded?.(heroId), [heroEnded, heroId]);
  return (
    <View ref={box} style={StyleSheet.absoluteFill} pointerEvents="none">
      {source && playing ? <HeroPicture key={playing.url} Surface={source.Surface} {...playing} onEnded={ended} /> : null}
    </View>
  );
}

function HeroPicture({ Surface, url, activePicture, onEnded }: {
  Surface: PreviewSource['Surface']; url: string; activePicture?: ActivePicture; onEnded(): void;
}) {
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [aspect, setAspect] = useState(0);
  if (!activePicture) return <Playing Surface={Surface} url={url} onEnded={onEnded} />;

  const frame = heroPictureFrame(size, aspect, activePicture);
  return <View style={heroClip} pointerEvents="none" onLayout={({ nativeEvent }) => {
    const { width, height } = nativeEvent.layout;
    setSize(previous => previous.width === width && previous.height === height ? previous : { width, height });
  }}>
    <View style={frame ? { position: 'absolute', ...frame } : [StyleSheet.absoluteFill, { opacity: 0 }]}>
      <Playing Surface={Surface} url={url} onEnded={onEnded} onVideoAspect={setAspect} />
    </View>
  </View>;
}

const heroClip = [StyleSheet.absoluteFill, { overflow: 'hidden' as const }];

/** The hero counts as visible only while some of it is on the screen itself. */
const ON_SCREEN: Reach = { below: 0, after: 0 };
