import { createContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ComponentProps } from 'react';
import { View, type HostInstance, type ViewStyle } from 'react-native';
import { nativeFocusOutline, supportsImperativeNativeProps } from './tv-focus';
import { GROUP_FOCUS, type groupLookStore } from './group-look';
import { homePosterPosition, samePosterPosition, type PosterRect } from './home-poster-position';

interface PosterOutline {
  view(): HostInstance | null;
  paint: ViewStyle;
  row: object | null;
}

type Position = { rect: PosterRect; target: PosterOutline } | null;

/** Only the overlay reads position changes. Cards publish focus through their existing group. */
export function homePosterOutline(content: () => HostInstance | null) {
  let focused: PosterOutline | null = null;
  let position: Position = null;
  let frame: number | undefined;
  let revision = 0;
  const listeners = new Set<() => void>();
  const publish = (rect: PosterRect | null, target: PosterOutline | null) => {
    if (position?.target === target && samePosterPosition(position?.rect ?? null, rect)) return;
    const next = rect && target ? { rect, target } : null;
    if (!position && !next) return;
    position = next;
    for (const notify of listeners) notify();
  };
  const refresh = (row?: object) => {
    if (!focused || (row && focused.row !== row) || frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      const target = focused;
      const root = content();
      const art = target?.view();
      if (!target || !root?.measureInWindow || !art?.measureInWindow) return;
      const measured = ++revision;
      root.measureInWindow((x, y, width, height) => {
        art.measureInWindow((left, top, w, h) => {
          if (focused !== target || revision !== measured || root !== content() || art !== target.view()) return;
          publish(homePosterPosition({ x: left, y: top, width: w, height: h }, { x, y, width, height }), target);
        });
      });
    });
  };
  return {
    refresh,
    focus(target: PosterOutline) {
      if (focused !== target) {
        focused = target;
        revision++;
        publish(null, null);
      }
      refresh();
    },
    blur(target: PosterOutline) {
      if (focused !== target) return;
      focused = null;
      revision++;
      publish(null, null);
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    snapshot: () => position,
    dispose() {
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      focused = null;
      revision++;
      publish(null, null);
    },
  };
}

type Outline = ReturnType<typeof homePosterOutline>;
export const HomePosterOutline = createContext<Outline | null>(null);
export const HomePosterGroup = createContext<ReturnType<typeof groupLookStore> | null>(null);

const directOutline = () => !!nativeFocusOutline() && supportsImperativeNativeProps();

export function HomePosterRing({ outline }: { outline: Outline }) {
  if (directOutline()) return null;
  return <MeasuredRing outline={outline} />;
}

function MeasuredRing({ outline }: { outline: Outline }) {
  const position = useSyncExternalStore(outline.subscribe, outline.snapshot, outline.snapshot);
  const { rect, target } = position ?? {};
  return <View pointerEvents="none" accessible={false} importantForAccessibility="no"
    style={rect && target ? {
      ...target.paint, position: 'absolute', zIndex: 2, left: rect.x, top: rect.y,
      width: rect.width, height: rect.height,
    } : { position: 'absolute', left: 0, top: 0, width: 1, height: 1, opacity: 0 }} />;
}

interface SurfaceProps extends ComponentProps<typeof View> {
  outline: Outline;
  group: ReturnType<typeof groupLookStore>;
  row: object | null;
  style: ViewStyle;
  paint: ViewStyle;
}

/** One rounded surface carries the artwork and its badges. Hosts without direct paint use the scroller ring. */
export function LitePosterSurface({ outline, group, row, style, paint, ...props }: SurfaceProps) {
  const view = useRef<HostInstance>(null);
  const { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius,
    outlineColor, outlineStyle, outlineWidth, outlineOffset } = paint;
  const target = useMemo<PosterOutline>(() => ({
    view: () => view.current, row,
    paint: { borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius,
      outlineColor, outlineStyle, outlineWidth, outlineOffset },
  }), [row, borderRadius, borderTopLeftRadius, borderTopRightRadius, borderBottomLeftRadius, borderBottomRightRadius,
    outlineColor, outlineStyle, outlineWidth, outlineOffset]);
  useLayoutEffect(() => {
    const surface = view.current;
    if (directOutline() && surface) {
      // The surface moves with both scroll axes. Only the two changing tiles
      // repaint, without measuring windows or committing overlay geometry.
      const update = () => surface.setNativeProps({ style: {
        outlineWidth: group.snapshot(GROUP_FOCUS).focus ? outlineWidth : 0,
      } });
      if (group.snapshot(GROUP_FOCUS).focus) update();
      return group.subscribe(GROUP_FOCUS, update);
    }
    const update = () => {
      if (group.snapshot(GROUP_FOCUS).focus) outline.focus(target);
      else outline.blur(target);
    };
    const unsubscribe = group.subscribe(GROUP_FOCUS, update);
    update();
    return () => { unsubscribe(); outline.blur(target); };
  }, [group, outline, target, outlineWidth]);
  return <View {...props} ref={view} collapsable={false}
    style={directOutline() ? { ...style, outlineColor, outlineStyle, outlineOffset } : style} />;
}
