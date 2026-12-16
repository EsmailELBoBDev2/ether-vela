import { useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet } from 'react-native';
import { VelaPlayerView } from '@vela/player';
import type { Snapshot, VelaPlayerViewProps } from '@vela/player-api';
import { watchHandoffWaitMs } from './watch-handoff-clock';

interface Props extends VelaPlayerViewProps {
  handoffFrom?: string;
}

const hidden = { opacity: 0 } as const;
const webPlayId = 1_000_000;
const holdLimitMs = 15_000;

/** Keep the existing surface mounted until the incoming session presents a paused frame and
 * the old title clock reaches it. Both surfaces run the stock platform player. */
export function WatchSessionHandoff({ handoffFrom, ref, ...view }: Props) {
  const id = view.plan?.sessionId;
  const [front, setFront] = useState({ id, key: 0 });
  const frontProps = useRef(view);
  const frontClock = useRef<{ snapshot: Snapshot; at: number } | undefined>(undefined);
  const [preroll, setPreroll] = useState<Snapshot>();
  const [promoted, setPromoted] = useState<string>();
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commandAtSwap = useRef<number | undefined>(undefined);
  const swap = !!id && !!front.id && id !== front.id && front.id === handoffFrom;
  const pending = useRef<string | undefined>(undefined);
  pending.current = swap ? id : undefined;

  if (id !== front.id && !swap) {
    setFront({ id, key: front.key });
    setPreroll(undefined);
    setPromoted(undefined);
  }
  if (!swap) {
    frontProps.current = view;
    commandAtSwap.current = view.command?.id;
  }

  const promote = () => {
    if (!id || pending.current !== id) return;
    pending.current = undefined;
    setFront({ id, key: 1 - front.key });
    setPromoted(id);
    setPreroll(undefined);
  };

  useEffect(() => {
    if (!swap) return;
    // The old source can end or the device can run out of decoder instances.
    // Fall through to an ordinary recovery if the handoff cannot complete.
    const limit = setTimeout(promote, holdLimitMs);
    return () => {
      clearTimeout(limit);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [swap, id, front.key]);

  const align = () => {
    if (!swap || preroll?.sessionId !== id || !preroll.videoPresented || preroll.waiting) return;
    if (timer.current) clearTimeout(timer.current);
    const old = frontClock.current;
    const wait = watchHandoffWaitMs(old?.snapshot, preroll.position, old ? Date.now() - old.at : 0);
    if (wait <= 0) promote();
    else timer.current = setTimeout(promote, wait);
  };

  useEffect(align, [swap, id, preroll]);
  useEffect(() => {
    if (swap && view.command && view.command.id !== commandAtSwap.current) promote();
  }, [swap, view.command]);

  const pausedPlan = useMemo(() => view.plan && { ...view.plan, state: 'paused' as const }, [view.plan]);
  // Web's paused plan is its transport intent. Send Play once when the prepared view takes over.
  const command = Platform.OS === 'web' && promoted === id && id
    ? view.command ? { ...view.command, id: webPlayId + 1 + view.command.id } : { type: 'play' as const, id: webPlayId }
    : view.command;
  const active = swap ? frontProps.current : view;
  return [
    <VelaPlayerView key={front.key} {...active} ref={ref} style={StyleSheet.absoluteFill} command={swap ? active.command : command}
      onSnapshot={snapshot => {
        if (snapshot.sessionId === front.id) frontClock.current = { snapshot, at: Date.now() };
        if (!swap) view.onSnapshot?.(snapshot);
        else if (snapshot.state === 'failed' || snapshot.state === 'ended' || snapshot.state === 'buffering') {
          if (preroll?.videoPresented) promote();
        }
        else align();
      }}
      onObservation={swap ? undefined : view.onObservation}
      onError={swap ? promote : view.onError}
      onSessionCommand={swap ? undefined : view.onSessionCommand}
      onSessionRefresh={swap ? undefined : view.onSessionRefresh} />,
    swap && <VelaPlayerView key={1 - front.key} plan={pausedPlan} preroll systemMediaControls={false}
      sound={{ muted: true }} audioShaping={view.audioShaping} videoFill={view.videoFill} captionInsets={view.captionInsets}
      style={[StyleSheet.absoluteFill, hidden]} onError={promote}
      onSnapshot={snapshot => {
        if (snapshot.sessionId !== id) return;
        if (snapshot.state === 'failed' || snapshot.state === 'ended') promote();
        else if (snapshot.videoPresented && !snapshot.waiting) setPreroll(previous =>
          previous?.sessionId === snapshot.sessionId && previous.position === snapshot.position ? previous : snapshot);
      }} />,
  ];
}
