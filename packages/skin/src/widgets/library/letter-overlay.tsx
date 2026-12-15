import { createContext, useContext, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { I18nManager, PixelRatio, Platform, StyleSheet, View, useWindowDimensions, type HostInstance } from 'react-native';
import { useHost, type SkinHost } from '../../host';
import { usePageTop } from '../../page-header';
import { RouteLayout, web, type GridLane } from '../../render-shared';
import { isTvFormFactor } from '../../tv-focus';
import { laneOffset, letterSpace, stripLengths, tenFootLane, tenFootUnit, type LetterSpaceValue } from './jump-model';
import { toolbarLayout } from './toolbar-model';

export const LetterSpace = createContext<LetterSpaceValue>(null);

type Frame = { x: number; width: number; top: number; height: number };

/** Phones keep the toolbar's Jump button: the strip is for tablets, desktop and TV.
 * Same width test as the compact toolbar. */
export function letterStripHost(host: Pick<SkinHost, 'viewport'>): boolean {
  return toolbarLayout(host.viewport.width, Platform.isTV) !== 'phone';
}

/** The free lane past the grid's end edge, below the toolbar. The strip has no space in the scroll flow. */
export function LetterOverlay({ children }: { children: ReactNode }) {
  const host = useHost();
  const { viewport, env } = host;
  const layout = useContext(RouteLayout)!;
  const pageTop = usePageTop(host);
  const frame = useRef<HostInstance>(null);
  const [bounds, setBounds] = useState<Frame>();
  const measure = useRef<() => void>(undefined);
  const tenFoot = isTvFormFactor();
  const unit = tenFoot ? tenFootUnit(viewport.width, viewport.height) : 1;
  const ratio = tenFoot ? PixelRatio.get() : 1;
  const lengths = stripLengths(unit, ratio);
  const gapTop = lengths.gapTop;
  const bottom = viewport.insets.bottom + lengths.gapBottom;
  const current = useSyncExternalStore(layout.gridLane.listen, layout.gridLane.get);
  // While a mounted grid measures again, keep its last lane so a focused letter stays mounted.
  const known = useRef<GridLane>(undefined);
  if (current) known.current = current;
  else if (current === undefined) known.current = undefined;
  useLayoutEffect(() => {
    let live = true;
    let pending = 0;
    let measuring = false;
    const update = () => {
      if (pending || measuring) return;
      pending = requestAnimationFrame(() => {
        pending = 0;
        const toolbar = layout.toolbar;
        if (!frame.current) return;
        if (!toolbar) {
          setBounds(old => old?.height === 0 ? old : { x: 0, width: 0, top: 0, height: 0 });
          return;
        }
        measuring = true;
        frame.current.measureInWindow((x, y, width, height) => {
          toolbar.measureInWindow((_left, toolbarY, toolbarWidth, toolbarHeight) => {
            measuring = false;
            if (!live || toolbar !== layout.toolbar || !toolbarWidth || !width || !height) return;
            // A non-sticky toolbar can scroll away. Keep the rail below the shell bar and the status bar.
            const covered = Math.max(0, pageTop, viewport.insets.top - y, toolbarY + toolbarHeight - y);
            // A native grid reads the cutoff on its next report: give it one now.
            if (layout.contentTop !== y + covered) {
              layout.contentTop = y + covered;
              layout.scrolled();
            }
            const top = covered + gapTop;
            const space = Math.max(0, height - top - bottom);
            setBounds(old => old?.top === top && old.height === space && old.x === x && old.width === width
              ? old : { x, width, top, height: space });
          });
        });
      });
    };
    measure.current = update;
    const unsubscribe = layout.onScroll(update);
    update();
    return () => { live = false; cancelAnimationFrame(pending); unsubscribe(); layout.contentTop = undefined; };
  }, [layout, bottom, gapTop, pageTop, viewport.insets.top]);
  const fontScale = Math.min(2, useWindowDimensions().fontScale);
  const lane = tenFoot ? tenFootLane(unit, fontScale, ratio) : env.small ? 18 : 24;
  const space = letterSpace(known.current, current === null, bounds, lane, lengths.narrowest);
  // The frame only measures the route, under everything; only the lane is drawn over the grid. With
  // a layer over the whole route (the toolbar included), tvOS moved Up from the titles past the
  // toolbar and kept Down on it.
  return <>
    <View ref={frame} collapsable={false} onLayout={() => measure.current?.()} testID="library-letter-frame"
      pointerEvents="none" style={[StyleSheet.absoluteFill, { zIndex: -1 }]} />
    {space && <View pointerEvents="box-none" style={{ position: 'absolute', zIndex: 19, top: bounds?.top ?? 0, width: space.width,
      ...laneOffset(space.left, !web && I18nManager.isRTL) }}>
      <LetterSpace.Provider value={space}>{children}</LetterSpace.Provider>
    </View>}
  </>;
}
