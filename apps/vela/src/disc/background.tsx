import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { VelaPlayerView } from '@vela/player';
import type { Command } from '@vela/player-api';
import type { DiscSceneBackgroundProps } from '@vela/skin';

const mute: Command = { id: 1, type: 'mute', muted: true };

export function DiscBackdrop({ plan, loop, muted }: DiscSceneBackgroundProps) {
  const [cycle, setCycle] = useState(0);
  const [visibleCycle, setVisibleCycle] = useState<string>();
  const key = `${plan.sessionId}:${cycle}`;
  return <VelaPlayerView key={key} plan={plan} ambient={muted} systemMediaControls={false}
    command={muted ? mute : undefined}
    onSnapshot={snapshot => {
      if (snapshot.sessionId !== plan.sessionId) return;
      if (snapshot.state === 'playing' || snapshot.state === 'paused') setVisibleCycle(key);
      if (loop && snapshot.state === 'ended') setCycle(current => current === cycle ? current + 1 : current);
    }}
    style={[StyleSheet.absoluteFill, visibleCycle !== key && { opacity: 0 }]} />;
}

export function renderDiscBackdrop(props: DiscSceneBackgroundProps) {
  return <DiscBackdrop {...props} />;
}
