// Pinned performance stats: a small card over the picture with the readings Playback info shows,
// read from the engine's latest report once a second while it is mounted. It redraws on its own, so
// the resting chrome keeps its slow clock (snapshot-pace.ts). Only its close button takes touches;
// on a ten-foot host that button is a stop only while the controls stand.
import { BlurView } from 'expo-blur';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View, type LayoutChangeEvent } from 'react-native';
import { msg } from '@vela/core';
import type { PlaybackPlan, Snapshot } from '@vela/player-api';
import { focusTarget } from '../../escape';
import { isTvFormFactor } from '../../tv-focus';
import { PlayerIcon } from './icons';
import type { PlayerLook } from './look';
import { performanceRows, pinnedReadings, readingSource, sameReadings, STATS_READ_MS } from './performance';

export const STATS_CLOSE = 'player-stats-close';
const registerStatsClose = focusTarget(STATS_CLOSE);

export const StatsOverlay = memo(function StatsOverlay({ visible, look, plan, latest, top, controlsUp, onClose, onCloseFocus, onLayout, onFocus }: {
  visible: boolean;
  look: PlayerLook;
  plan: PlaybackPlan | null;
  latest(): Snapshot | null;
  top: number;
  /** The controls stand: a TV focus engine may then reach the close button. */
  controlsUp: boolean;
  onClose(): void;
  /** Whether the close button holds focus, so closing can hand focus on. */
  onCloseFocus?(focused: boolean): void;
  onLayout(event: LayoutChangeEvent): void;
  onFocus?(): void;
}) {
  const current = useRef({ plan, latest });
  current.current = { plan, latest };
  const [readings, setReadings] = useState(() => pinnedReadings(plan, latest()));
  const sample = useRef(readings);
  const refresh = () => {
    const previous = sample.current;
    const next = pinnedReadings(current.current.plan, current.current.latest(), previous);
    sample.current = next;
    if (!sameReadings(previous, next)) setReadings(next);
  };
  // Another episode or source: the last figures go at once, not at the next tick. A seek gives each row two
  // refreshes to catch up on the same steady clock.
  const source = readingSource(plan);
  useLayoutEffect(refresh, [source]);
  useEffect(() => {
    const timer = setInterval(refresh, STATS_READ_MS);
    return () => clearInterval(timer);
  }, []);
  const rows = performanceRows(readings);
  const tenFoot = isTvFormFactor();
  const label = [look.factText(), { letterSpacing: look.size(0.6), textTransform: 'uppercase' as const }];
  const value = [tenFoot ? { ...look.factText(look.ink), fontWeight: '600' as const } : look.text(14, 600), { fontVariant: ['tabular-nums' as const] }];
  // The alerts' and the bars' own inset, so the card lines up with them.
  const inset = look.gutter;
  const radius = Math.min(look.radiusPanel, look.size(14));
  // Sized to its readings: a narrow card for one or two, never wider than the frame allows. Only
  // the backdrop is clipped to the rounded edge, so a focused close button keeps its whole ring.
  return (
    <View testID={visible ? 'player-stats' : undefined} pointerEvents={visible ? 'box-none' : 'none'}
      aria-hidden={!visible} accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      onLayout={onLayout} onFocus={visible ? onFocus : undefined}
      style={{ position: 'absolute', opacity: visible ? 1 : 0, top, left: inset, minWidth: look.size(tenFoot ? 220 : 180), maxWidth: look.frameWidth - inset * 2 }}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { borderRadius: radius, borderWidth: 1, borderColor: look.glassEdge, overflow: 'hidden' }]}>
        <BlurView intensity={60} tint="dark" style={StyleSheet.absoluteFill} />
        <View style={[StyleSheet.absoluteFill, { backgroundColor: look.popover }]} />
      </View>
      <View pointerEvents={visible ? 'box-none' : 'none'} style={{ flexDirection: 'row', alignItems: 'center', gap: look.size(8), paddingStart: look.size(12) }}>
        <Text accessibilityRole="header" style={[look.text(13, 650), { flexGrow: 1, flexShrink: 1 }]}>{msg('player.stats')}</Text>
        {/* On every ten-foot host (a TV focus engine or a web TV's own focus) the X is a stop only while the
            controls stand; at rest the card shows its figures and nothing to land on. */}
        {visible && (!tenFoot || controlsUp)
          // Drawn like Playback info's close: a focus fill, no growth, so it never covers a reading or leaves the card.
          ? <Pressable ref={registerStatsClose} testID={STATS_CLOSE} accessibilityRole="button" accessibilityLabel={msg('player.stats.close')} onPress={onClose}
              onFocus={() => onCloseFocus?.(true)} onBlur={() => onCloseFocus?.(false)}
              style={({ focused, hovered }: { focused?: boolean; hovered?: boolean }) => ({ width: look.size(44), height: look.size(44), margin: look.size(4), alignItems: 'center',
                justifyContent: 'center', borderRadius: look.radiusControl, backgroundColor: focused ? look.ink : hovered ? look.controlHover : 'transparent' })}>
              {({ focused }: { focused?: boolean }) => <PlayerIcon name="close" size={look.size(22)} color={focused ? look.inkInverse : look.ink} />}
            </Pressable>
          : <View style={{ width: look.size(44), height: look.size(44), margin: look.size(4), alignItems: 'center', justifyContent: 'center' }}>
              <PlayerIcon name="close" size={look.size(22)} color={look.ink} />
            </View>}
      </View>
      {rows.length ? (
        <View pointerEvents="none" style={look.small
          ? { flexDirection: 'row', flexWrap: 'wrap', columnGap: look.size(16), rowGap: look.size(8), paddingHorizontal: look.size(12), paddingBottom: look.size(12) }
          : { gap: look.size(6), paddingHorizontal: look.size(12), paddingBottom: look.size(12) }}>
          {rows.map(row => (
            <View key={row.key} testID={`player-stats-${row.key}`} style={look.small
              ? { gap: look.size(2) }
              : { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: look.size(16) }}>
              <Text style={label}>{row.label}</Text>
              <Text style={[value, look.small ? null : { textAlign: 'right' }]}>{row.value}</Text>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
});
