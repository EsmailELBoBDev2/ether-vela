import { useState } from 'react';
import { StyleSheet } from 'react-native';
import { VelaPlayerView } from '@vela/player';
import type { Command } from '@vela/player-api';
import type { DiscSceneBackgroundProps } from '@vela/skin';

const mute: Command = { id: 1, type: 'mute', muted: true };

export function DiscBackdrop({ plan, loop, muted }: DiscSceneBackgroundProps) {
  const [cycle, setCycle] = useState(0);
  return <VelaPlayerView key={`${plan.sessionId}:${cycle}`} plan={plan} ambient={muted}
    command={muted ? mute : undefined}
    onSnapshot={snapshot => {
      if (loop && snapshot.sessionId === plan.sessionId && snapshot.state === 'ended') {
        setCycle(current => current === cycle ? current + 1 : current);
      }
    }}
    style={StyleSheet.absoluteFill} />;
}

export function renderDiscBackdrop(props: DiscSceneBackgroundProps) {
  return <DiscBackdrop {...props} />;
}
