import { useContext, useLayoutEffect, useRef } from 'react';
import { StyleSheet, View, type HostInstance } from 'react-native';
import { fill } from '../../resolve';
import { useHost, type SkinHost, type WidgetProps } from '../../host';
import { ScreenActive } from '../../screen-active';
import { IMPRESSION_DWELL_MS } from './impression-dwell';
import { ImpressionClips, observeImpression } from './impression-viewport';

// All cards that can establish exposure of the same row share its observation lifetime.
const observations = new WeakMap<NonNullable<SkinHost['reportImpression']>, Map<string, Set<() => void> | null>>();

export function Observe({ params, ctx }: WidgetProps) {
  const { env, reportImpression } = useHost();
  // A card in a shelf establishes exposure of its row. The hero and standalone
  // cards use their authored entry receipt, and selection still uses the card's own.
  const receipt = ctx.row?.receipt || fill(params.receipt, ctx, env);
  const active = useContext(ScreenActive);
  const clip = useContext(ImpressionClips);
  const ref = useRef<HostInstance>(null);

  useLayoutEffect(() => {
    if (!ref.current || !active || !receipt || !reportImpression) return;
    let viewer = observations.get(reportImpression);
    if (!viewer) {
      viewer = new Map();
      observations.set(reportImpression, viewer);
    }
    const current = viewer.get(receipt);
    if (current === null) return;
    const group = current ?? new Set<() => void>();
    viewer.set(receipt, group);
    const stop = observeImpression(ref.current, clip, () => {
      viewer.set(receipt, null);
      for (const cancel of group) cancel();
      group.clear();
      reportImpression(receipt, IMPRESSION_DWELL_MS);
    });
    group.add(stop);
    return () => {
      stop();
      group.delete(stop);
      if (!group.size && viewer.get(receipt) === group) viewer.delete(receipt);
    };
  }, [active, clip, receipt, reportImpression]);

  if (!active || !receipt || !reportImpression) return null;
  return <View ref={ref} collapsable={false} pointerEvents="none" accessible={false} style={StyleSheet.absoluteFill} />;
}
