// Shared paused-overlay horizontal rail primitive used by Chapters and Play Queue on every platform.
// Visuals follow PausedCast (look.page backing, look.radiusControl, focused = look.ink / look.inkInverse).
// No Platform.OS checks: all platform facts arrive through `look`.
import { Image as ExpoImage } from 'expo-image';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentRef,
  type ReactNode,
} from 'react';
import {
  findNodeHandle,
  ScrollView,
  Text,
  TVFocusGuideView,
  View,
} from 'react-native';
import { msg, type Card, type TrickplayFrame } from '@vela/core';
import { FocusPressable } from '../../focus';
import { isFocusVisible } from '../../focus-visible';
import { chapterAt, chapterProgress } from './chapters';
import type { PlayQueue, PlayerChromeState } from './context';
import type { PlayerLook } from './look';
import {
  chapterThumbnailOrder,
  MAX_CHAPTER_THUMB_SHEETS,
  PAUSED_CHAPTERS_TEST_ID,
  PAUSED_PLAY_QUEUE_TEST_ID,
  PAUSED_RAIL_CARD_MAX_WIDTH,
  PAUSED_RAIL_CARD_MIN_WIDTH,
  PAUSED_RAIL_CARD_WIDTH,
  pausedRailCardId,
  pausedRailEntryIndex,
  pausedRailStripLayout,
  playQueueArtwork,
  playQueueMeta,
  railScrollOffset,
  type PausedRailKind,
} from './paused-rails-model';
import { timecode, type ChapterMark, type PlayerView } from './present';

export interface PausedRailItem {
  key: string;
  eyebrow: string;
  title: string;
  accessibilityLabel: string;
  imageUri?: string;
  trickplayFrame?: TrickplayFrame;
  active?: boolean;
  progress?: number;
  disabled?: boolean;
  onPress(): void;
}

export interface PausedRailProps {
  kind: PausedRailKind;
  title: string;
  testID: string;
  look: PlayerLook;
  items: readonly PausedRailItem[];
  defaultIndex?: number;
  rememberedIndex?: number;
  bottom: number;
  height: number;
  zIndex?: number;
  availableWidth: number;
  nextFocusUp?: number;
  nextFocusDown?: number;
  onEntryNode?(tag: number | undefined): void;
  onRememberIndex?(index: number): void;
  onFocusActivity?(): void;
}

/** Shared horizontal paused rail: header + horizontally scrollable focusable cards. */
export function PausedRail({
  kind,
  title,
  testID,
  look,
  items,
  defaultIndex = 0,
  rememberedIndex,
  bottom,
  height,
  zIndex,
  availableWidth,
  nextFocusUp,
  nextFocusDown,
  onEntryNode,
  onRememberIndex,
  onFocusActivity,
}: PausedRailProps) {
  const scroller = useRef<ComponentRef<typeof ScrollView>>(null);
  const nodesRef = useRef<Map<number, number>>(new Map());
  const lastReportedNode = useRef<number | undefined>(undefined);
  const [nodeVersion, setNodeVersion] = useState(0);

  const size = look.small ? 'small' : 'regular';
  const gap = look.size(6);
  const padding = look.size(4);
  const headerPadTop = look.size(look.short ? 4 : 5);
  const headerPadBottom = look.size(2);
  const headerFont = look.size(10);
  const headerHeight = headerPadTop + headerPadBottom + Math.ceil(headerFont * 1.3);
  const cardHeight = Math.max(look.size(34), height - headerHeight - padding);

  const layout = pausedRailStripLayout(
    items.length,
    availableWidth,
    look.size(PAUSED_RAIL_CARD_WIDTH[size]),
    look.size(PAUSED_RAIL_CARD_MIN_WIDTH[size]),
    look.size(PAUSED_RAIL_CARD_MAX_WIDTH[size]),
    gap,
    padding,
  );

  const entryIndex = pausedRailEntryIndex(kind, items.length, rememberedIndex, defaultIndex);

  const reportEntry = useCallback((tag: number | undefined) => {
    if (lastReportedNode.current === tag) return;
    lastReportedNode.current = tag;
    onEntryNode?.(tag);
  }, [onEntryNode]);

  useEffect(() => {
    reportEntry(entryIndex >= 0 ? nodesRef.current.get(entryIndex) : undefined);
  }, [entryIndex, nodeVersion, reportEntry]);

  useEffect(() => () => {
    if (lastReportedNode.current !== undefined) {
      lastReportedNode.current = undefined;
      onEntryNode?.(undefined);
    }
  }, [onEntryNode]);

  // Open on the entry card (e.g., playing chapter) without chasing the playhead during browsing.
  const initialScroll = useRef(false);
  useEffect(() => {
    if (initialScroll.current || !layout.scrollable || entryIndex <= 0) return;
    initialScroll.current = true;
    const x = railScrollOffset(entryIndex, items.length, layout.cardWidth, gap, padding, layout.stripWidth);
    if (x > 0) scroller.current?.scrollTo({ x, animated: false });
  }, [entryIndex, gap, items.length, layout.cardWidth, layout.scrollable, layout.stripWidth, padding]);

  const registerCard = useCallback((index: number, ref: ComponentRef<typeof FocusPressable> | null) => {
    const tag = ref ? (findNodeHandle(ref as never) ?? undefined) : undefined;
    const prev = nodesRef.current.get(index);
    if (tag === undefined) {
      if (prev !== undefined) {
        nodesRef.current.delete(index);
        setNodeVersion(v => v + 1);
      }
      return;
    }
    if (prev !== tag) {
      nodesRef.current.set(index, tag);
      setNodeVersion(v => v + 1);
    }
  }, []);

  const handleCardFocus = useCallback((index: number) => {
    onRememberIndex?.(index);
    onFocusActivity?.();
    if (layout.scrollable) {
      const x = railScrollOffset(index, items.length, layout.cardWidth, gap, padding, layout.stripWidth);
      scroller.current?.scrollTo({ x, animated: !look.still });
    }
  }, [gap, items.length, layout.cardWidth, layout.scrollable, layout.stripWidth, look.still, onFocusActivity, onRememberIndex, padding]);

  if (layout.stripWidth <= 0) return null;

  const content = (
    <>
      <View
        pointerEvents="none"
        style={{
          paddingHorizontal: look.size(8),
          paddingTop: headerPadTop,
          paddingBottom: headerPadBottom,
        }}
      >
        <Text
          accessibilityRole="header"
          numberOfLines={1}
          style={[
            look.text(10, 700, look.inkQuiet),
            { letterSpacing: look.size(1.2), textTransform: 'uppercase' },
          ]}
        >
          {title}
        </Text>
      </View>
      <ScrollView
        ref={scroller}
        horizontal
        scrollEnabled={layout.scrollable}
        showsHorizontalScrollIndicator={false}
        removeClippedSubviews={false}
        accessibilityLabel={title}
        style={{ width: layout.stripWidth, maxWidth: availableWidth, flex: 1 }}
        contentContainerStyle={{
          gap,
          paddingHorizontal: padding,
          paddingBottom: padding,
          alignItems: 'stretch',
          flexGrow: 0,
        }}
      >
        {items.map((item, index) => {
          const ownTag = nodesRef.current.get(index);
          const leftTag = index > 0 ? nodesRef.current.get(index - 1) : ownTag;
          const rightTag = index + 1 < items.length ? nodesRef.current.get(index + 1) : ownTag;
          return (
            <PausedRailCard
              key={item.key}
              index={index}
              testID={pausedRailCardId(kind, index)}
              look={look}
              item={item}
              width={layout.cardWidth}
              minWidth={layout.minCardWidth}
              maxWidth={layout.maxCardWidth}
              height={cardHeight}
              nextFocusUp={look.tv ? nextFocusUp : undefined}
              nextFocusDown={look.tv ? nextFocusDown : undefined}
              nextFocusLeft={look.tv ? leftTag : undefined}
              nextFocusRight={look.tv ? rightTag : undefined}
              onRegister={registerCard}
              onFocusCard={handleCardFocus}
            />
          );
        })}
      </ScrollView>
    </>
  );

  const shellStyle = {
    position: 'absolute' as const,
    left: look.gutter,
    bottom,
    height,
    zIndex,
    width: layout.stripWidth,
    maxWidth: availableWidth,
    borderRadius: look.radiusControl,
    backgroundColor: look.page,
    overflow: 'hidden' as const,
  };

  if (look.tv && TVFocusGuideView) {
    return (
      <TVFocusGuideView
        testID={testID}
        autoFocus
        trapFocusLeft
        trapFocusRight
        style={shellStyle}
      >
        {content}
      </TVFocusGuideView>
    );
  }

  return (
    <View testID={testID} pointerEvents="box-none" style={shellStyle}>
      {content}
    </View>
  );
}

interface CardProps {
  index: number;
  testID: string;
  look: PlayerLook;
  item: PausedRailItem;
  width: number;
  minWidth: number;
  maxWidth: number;
  height: number;
  nextFocusUp?: number;
  nextFocusDown?: number;
  nextFocusLeft?: number;
  nextFocusRight?: number;
  onRegister(index: number, ref: ComponentRef<typeof FocusPressable> | null): void;
  onFocusCard(index: number): void;
}

function PausedRailCard({
  index,
  testID,
  look,
  item,
  width,
  minWidth,
  maxWidth,
  height,
  nextFocusUp,
  nextFocusDown,
  nextFocusLeft,
  nextFocusRight,
  onRegister,
  onFocusCard,
}: CardProps) {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [failedUri, setFailedUri] = useState('');

  const attachRef = useCallback((node: ComponentRef<typeof FocusPressable> | null) => {
    onRegister(index, node);
  }, [index, onRegister]);

  const thumbHeight = Math.max(look.size(26), height - look.size(10));
  const thumbWidth = Math.round(thumbHeight * (16 / 9));
  const thumbRadius = Math.max(2, look.radiusControl - 2);
  const hasImage = !!item.imageUri && item.imageUri !== failedUri;

  let media: ReactNode = null;
  if (hasImage) {
    media = (
      <View
        style={{
          width: thumbWidth,
          height: thumbHeight,
          borderRadius: thumbRadius,
          overflow: 'hidden',
          backgroundColor: look.raised,
          flexShrink: 0,
        }}
      >
        <ExpoImage
          source={{ uri: item.imageUri }}
          contentFit="cover"
          transition={0}
          style={{ width: thumbWidth, height: thumbHeight }}
          onError={() => setFailedUri(item.imageUri ?? '')}
        />
      </View>
    );
  } else if (item.trickplayFrame) {
    media = (
      <TrickplayThumb
        frame={item.trickplayFrame}
        width={thumbWidth}
        height={thumbHeight}
        radius={thumbRadius}
        background={look.raised}
      />
    );
  }

  return (
    <FocusPressable
      ref={attachRef}
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={item.accessibilityLabel}
      accessibilityState={{ selected: !!item.active, disabled: !!item.disabled }}
      disabled={item.disabled}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      nextFocusLeft={nextFocusLeft}
      nextFocusRight={nextFocusRight}
      onPress={item.onPress}
      onHoverIn={() => setHovered(true)}
      onHoverOut={() => setHovered(false)}
      onFocus={event => {
        setFocused(look.tv || isFocusVisible(event.currentTarget));
        onFocusCard(index);
      }}
      onPointerDown={() => setFocused(false)}
      onBlur={() => setFocused(false)}
      style={{
        width,
        minWidth,
        maxWidth,
        height,
        flexGrow: 0,
        flexShrink: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: look.size(8),
        padding: look.size(4),
        paddingRight: look.size(10),
        borderRadius: look.radiusControl,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: focused ? look.ink : item.active ? look.glassEdgeStrong : look.glassEdge,
        backgroundColor: focused ? look.ink : hovered || item.active ? look.controlHover : look.glass,
      }}
    >
      {media}
      <View style={{ flex: 1, minWidth: 0, gap: look.size(2) }}>
        {item.eyebrow ? (
          <Text
            numberOfLines={1}
            style={[
              look.text(11, 650, focused ? look.inkInverse : item.active ? look.accent : look.inkQuiet),
              { fontVariant: ['tabular-nums'] },
            ]}
          >
            {item.eyebrow}
          </Text>
        ) : null}
        <Text
          numberOfLines={1}
          style={look.text(13, 600, focused ? look.inkInverse : look.ink)}
        >
          {item.title}
        </Text>
      </View>
      {item.active && item.progress !== undefined ? (
        <View
          pointerEvents="none"
          style={{
            position: 'absolute',
            left: 0,
            bottom: 0,
            height: look.size(3),
            width: `${Math.max(0, Math.min(1, item.progress)) * 100}%`,
            backgroundColor: look.accent,
          }}
        />
      ) : null}
    </FocusPressable>
  );
}

function TrickplayThumb({
  frame,
  width,
  height,
  radius,
  background,
}: {
  frame: TrickplayFrame;
  width: number;
  height: number;
  radius: number;
  background: string;
}) {
  const source = useMemo(() => ({ uri: frame.uri }), [frame.uri]);
  return (
    <View
      style={{
        width,
        height,
        borderRadius: radius,
        overflow: 'hidden',
        backgroundColor: background,
        flexShrink: 0,
      }}
    >
      <ExpoImage
        source={source}
        contentFit="fill"
        cachePolicy="memory"
        transition={0}
        style={{
          position: 'absolute',
          width: width * frame.columns,
          height: height * frame.rows,
          left: -frame.column * width,
          top: -frame.row * height,
        }}
      />
    </View>
  );
}

/**
 * Fetch chapter trickplay stills sequentially outward from the playing chapter, capped at
 * `MAX_CHAPTER_THUMB_SHEETS` distinct sheets so TrickplayCache's 4-sheet LRU never thrashes.
 */
function useChapterThumbnails(
  chapters: readonly ChapterMark[],
  current: number,
  thumbnail: PlayerChromeState['thumbnail'] | undefined,
): ReadonlyMap<string, TrickplayFrame> {
  const [frames, setFrames] = useState<Map<string, TrickplayFrame>>(() => new Map());
  const order = useMemo(() => chapterThumbnailOrder(chapters.length, current), [chapters.length, current]);

  useEffect(() => {
    if (!thumbnail || !chapters.length) {
      setFrames(previous => (previous.size ? new Map() : previous));
      return;
    }
    let cancelled = false;
    const loaded = new Map<string, TrickplayFrame>();
    const sheets = new Set<string>();
    let cursor = 0;
    let attempts = 0;

    const step = () => {
      let changed = false;
      while (cursor < order.length && sheets.size < MAX_CHAPTER_THUMB_SHEETS) {
        const chapter = chapters[order[cursor]!]!;
        if (chapter.thumbnail) {
          cursor++;
          attempts = 0;
          continue;
        }
        const frame = thumbnail.frame(chapter.seconds);
        if (frame) {
          loaded.set(chapter.id, frame);
          sheets.add(frame.uri);
          changed = true;
          cursor++;
          attempts = 0;
          continue;
        }
        attempts++;
        if (attempts > 2) {
          cursor++;
          attempts = 0;
          continue;
        }
        break;
      }
      if (changed && !cancelled) setFrames(new Map(loaded));
    };

    const unsubscribe = thumbnail.subscribe(() => {
      if (!cancelled) step();
    });
    step();

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [chapters, order, thumbnail]);

  return frames;
}

export interface PausedChaptersRailProps {
  look: PlayerLook;
  view: Pick<PlayerView, 'chapters' | 'position' | 'duration'>;
  thumbnail?: PlayerChromeState['thumbnail'];
  disabled: boolean;
  onSeek(seconds: number): void;
  bottom: number;
  height: number;
  zIndex?: number;
  availableWidth: number;
  rememberedIndex?: number;
  nextFocusUp?: number;
  nextFocusDown?: number;
  onEntryNode?(tag: number | undefined): void;
  onRememberIndex?(index: number): void;
  onFocusActivity?(): void;
}

export function PausedChaptersRail({
  look,
  view,
  thumbnail,
  disabled,
  onSeek,
  bottom,
  height,
  zIndex,
  availableWidth,
  rememberedIndex,
  nextFocusUp,
  nextFocusDown,
  onEntryNode,
  onRememberIndex,
  onFocusActivity,
}: PausedChaptersRailProps) {
  const current = chapterAt(view.chapters, view.position);
  const trickplayFrames = useChapterThumbnails(view.chapters, current, thumbnail);

  const items = useMemo<PausedRailItem[]>(() => view.chapters.map((chapter, index) => {
    const start = timecode(chapter.seconds);
    const active = index === current;
    return {
      key: chapter.id,
      eyebrow: start,
      title: chapter.name,
      accessibilityLabel: `${start}, ${chapter.name}`,
      imageUri: chapter.thumbnail,
      trickplayFrame: chapter.thumbnail ? undefined : trickplayFrames.get(chapter.id),
      active,
      progress: active ? chapterProgress(view.chapters, index, view.position, view.duration) : undefined,
      disabled,
      onPress: () => onSeek(chapter.seconds),
    };
  }), [current, disabled, onSeek, trickplayFrames, view.chapters, view.duration, view.position]);

  return (
    <PausedRail
      kind="chapters"
      title={msg('ui.chapters')}
      testID={PAUSED_CHAPTERS_TEST_ID}
      look={look}
      items={items}
      defaultIndex={current}
      rememberedIndex={rememberedIndex}
      bottom={bottom}
      height={height}
      zIndex={zIndex}
      availableWidth={availableWidth}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      onEntryNode={onEntryNode}
      onRememberIndex={onRememberIndex}
      onFocusActivity={onFocusActivity}
    />
  );
}

export interface PausedPlayQueueRailProps {
  look: PlayerLook;
  playQueue: PlayQueue;
  bottom: number;
  height: number;
  zIndex?: number;
  availableWidth: number;
  rememberedIndex?: number;
  nextFocusUp?: number;
  nextFocusDown?: number;
  onEntryNode?(tag: number | undefined): void;
  onRememberIndex?(index: number): void;
  onFocusActivity?(): void;
}

export function PausedPlayQueueRail({
  look,
  playQueue,
  bottom,
  height,
  zIndex,
  availableWidth,
  rememberedIndex,
  nextFocusUp,
  nextFocusDown,
  onEntryNode,
  onRememberIndex,
  onFocusActivity,
}: PausedPlayQueueRailProps) {
  const items = useMemo<PausedRailItem[]>(() => playQueue.episodes.map((episode: Card) => {
    const meta = playQueueMeta(episode, (season, number) => msg('player.nextEpisodeNumber', { season, episode: number }));
    const art = playQueueArtwork(episode);
    return {
      key: episode.id,
      eyebrow: meta,
      title: episode.name,
      accessibilityLabel: [meta, episode.name].filter(Boolean).join(', '),
      imageUri: art || undefined,
      onPress: () => playQueue.play(episode),
    };
  }), [playQueue]);

  return (
    <PausedRail
      kind="playQueue"
      title={msg('player.pause.playQueue')}
      testID={PAUSED_PLAY_QUEUE_TEST_ID}
      look={look}
      items={items}
      defaultIndex={0}
      rememberedIndex={rememberedIndex}
      bottom={bottom}
      height={height}
      zIndex={zIndex}
      availableWidth={availableWidth}
      nextFocusUp={nextFocusUp}
      nextFocusDown={nextFocusDown}
      onEntryNode={onEntryNode}
      onRememberIndex={onRememberIndex}
      onFocusActivity={onFocusActivity}
    />
  );
}
