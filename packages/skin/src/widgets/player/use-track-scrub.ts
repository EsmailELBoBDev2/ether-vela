import { useEffect, useRef, useState, type ComponentRef } from 'react';
import type { GestureResponderEvent, View } from 'react-native';
import { scrubResponder, scrubResult, type ScrubGesture } from './scrub-gesture';

export function useTrackScrub(duration: number, commit: (value: number) => void, live = false) {
  const track = useRef<ComponentRef<typeof View>>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const apply = useRef<(gesture: ScrubGesture | null) => void>(() => {});
  apply.current = gesture => {
    const result = gesture && scrubResult(gesture, duration);
    setPreview(result?.preview ?? null);
    const value = result?.seek ?? (live ? result?.preview : null);
    if (value != null) commit(value);
  };
  const [responder] = useState(() => scrubResponder(gesture => apply.current(gesture)));
  useEffect(() => {
    if (duration <= 0) responder.cancel();
  }, [duration, responder]);
  useEffect(() => () => responder.cancel(false), [responder]);
  return {
    track,
    preview,
    handlers: {
      onResponderGrant: (event: GestureResponderEvent) => responder.begin(track.current, event.nativeEvent.pageX),
      onResponderMove: (event: GestureResponderEvent) => responder.move(event.nativeEvent.pageX),
      onResponderRelease: (event: GestureResponderEvent) => responder.release(event.nativeEvent.pageX),
      onResponderTerminate: () => responder.cancel(),
    },
  };
}
