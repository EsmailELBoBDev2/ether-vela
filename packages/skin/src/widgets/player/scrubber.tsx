// The timeline: buffered ranges, the played fill, chapter marks and a thumb. Dragging (pointer
// or touch) moves the thumb at once, with limited seeks during a drag on capable hosts.
// The final seek lands on release; the thumb stays where it was let go
// until the engine's position catches up, so it never jumps back. On TV the focused timeline
// takes left and right as the chosen intervals and seeks when the presses stop. On the web the
// timeline is a focusable slider: the arrows use the same intervals (the chrome's shortcuts), Page Up and
// Page Down a minute, Home and End go to the start and the end. A bubble over the thumb shows the
// target time and, once a session offers trickplay, its frame: while dragging, and on TV while the
// remote steps and until the picture gets there.
import type { TrickplayFrame } from '@vela/core';
import { FocusPressable as Pressable } from '../../focus';
import { Image } from 'expo-image';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentRef, type RefObject } from 'react';
import { Platform, Text, View, type GestureResponderEvent } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import { msg } from '@vela/core';
import type { PlayerChromeState } from './context';
import type { PlayerLook } from './look';
import { bubbleLeft, scrubPreviewClearance, scrubberReach, timecode, type PlayerView } from './present';
import { SCRUBBER_TEST_ID, type RemoteTimeline, type TimelinePress } from './remote-actions';
import { REMOTE_TRACE, traceRemoteEntry } from './remote-trace';
import { measureScrubTrack, scrubFraction, scrubResult, type ScrubGesture } from './scrub-gesture';
import { useTimelineFocus } from './player-focus';

const PAGE_SECONDS = 60;
/** TV: the presses stop for this long, then the timeline seeks. */
const SETTLE_MS = 650;
const STALE_REPEAT_MS = 500;
/** A released target is held until the engine reports a position this close, or this long passes. */
const CAUGHT_UP_SECONDS = 1.5;
const HOLD_MS = 5000;

interface TimelineHold {
  direction: -1 | 1;
  start: number;
  timer?: ReturnType<typeof setInterval>;
  stale?: ReturnType<typeof setTimeout>;
}

interface Props {
  look: PlayerLook;
  view: PlayerView;
  seekBack: number;
  seekForward: number;
  disabled: boolean;
  routeFocused?: boolean;
  remoteTimeline: RefObject<RemoteTimeline | null>;
  /** The timeline gained or lost focus. */
  onFocusChange?(focused: boolean): void;
  liveScrubSeek?: boolean;
  onSeek(seconds: number): void;
  /** Dragging or stepping: the chrome stays up meanwhile. */
  onActive(active: boolean): void;
  onPreviewClearance(clearance: number): void;
  thumbnail?: PlayerChromeState['thumbnail'];
  /** TV: take focus as the chrome comes up (after a step from the remote). */
  preferred?: boolean;
  /** The target of a step the chrome took a moment ago, not yet reported by the engine. */
  stepFrom?(): number | null;
  /** A live rewind window: how a point reads (its distance behind live), and the live edge marked at the end. */
  live?: { label(seconds: number): string; color: string; atEdge: boolean };
}

export function Scrubber({ look, view, seekBack, seekForward, disabled, routeFocused, remoteTimeline, onFocusChange, onSeek, onActive, onPreviewClearance, thumbnail, preferred, stepFrom, live, liveScrubSeek }: Props) {
  const say = (seconds: number) => (live ? live.label(seconds) : timecode(seconds));
  // Its focus at a reveal: one entry, which decides how the host focuses it (player-focus.ts).
  const pressRef = useRef<ComponentRef<typeof Pressable>>(null);
  const focus = useTimelineFocus(pressRef as never, !!preferred);
  const box = useRef<ComponentRef<typeof View>>(null);
  const gesture = useRef<ScrubGesture | null>(null);
  const [target, setTarget] = useState<number | null>(null);
  const [held, setHeld] = useState<{ seconds: number; at: number } | null>(null);
  const [focused, setFocused] = useState(false);
  /** The timeline's width, so the bubble can stay over it at either end. */
  const [trackWidth, setTrackWidth] = useState(0);
  const thumbX = useSharedValue(0);
  const settle = useRef<{ timer: ReturnType<typeof setTimeout>; run(): void } | null>(null);
  const pendingPress = useRef<TimelinePress | null>(null);
  const repeat = useRef<TimelineHold | null>(null);
  const stepTarget = useRef<number | null>(null);
  const duration = view.duration;
  const remoteDisabled = disabled || duration <= 0 || routeFocused === false;
  const stopRepeat = useCallback((direction?: -1 | 1) => {
    if (pendingPress.current && (!direction || pendingPress.current.direction === direction)) {
      pendingPress.current.state = 'interrupted';
      pendingPress.current = null;
    }
    if (!repeat.current || (direction && repeat.current.direction !== direction)) return;
    clearInterval(repeat.current.timer);
    clearTimeout(repeat.current.stale);
    repeat.current = null;
  }, []);

  // Let go of a released target once the engine is there (or has had its chance).
  useEffect(() => {
    if (!held) return;
    if (Math.abs(view.position - held.seconds) < CAUGHT_UP_SECONDS) setHeld(null);
    const timer = setTimeout(() => setHeld(null), Math.max(0, held.at + HOLD_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [held, view.position]);

  const cancelSettle = () => {
    clearTimeout(settle.current?.timer);
    settle.current = null;
  };

  const commit = (seconds: number, alreadySent = false) => {
    const clamped = Math.max(0, Math.min(duration, seconds));
    cancelSettle();
    stepTarget.current = null;
    setTarget(null);
    setHeld({ seconds: clamped, at: Date.now() });
    onActive(false);
    if (!alreadySent) onSeek(clamped);
  };

  const cancelGesture = () => {
    gesture.current = null;
    setTarget(null);
    onActive(false);
  };

  const updateGesture = (press: ScrubGesture) => {
    const now = performance.now();
    const { preview, seek } = scrubResult(press, duration, liveScrubSeek ? now : undefined);
    if (press.released) {
      if (seek !== null || press.lastSeek) {
        gesture.current = null;
        commit(seek ?? press.lastSeek!.seconds, seek === null);
      } else if (press.bounds) {
        cancelGesture();
      }
      return;
    }
    setTarget(preview);
    if (seek !== null) {
      press.lastSeek = { seconds: seek, at: now };
      onSeek(seek);
    }
  };

  const grant = (event: GestureResponderEvent) => {
    const track = box.current;
    if (!track) return;
    cancelSettle();
    stepTarget.current = null;
    const press: ScrubGesture = { pageX: event.nativeEvent.pageX, released: false };
    gesture.current = press;
    setTarget(null);
    onActive(true);
    measureScrubTrack(track, bounds => {
      if (gesture.current !== press) return;
      press.bounds = bounds;
      updateGesture(press);
    });
  };

  const updatePointer = (event: GestureResponderEvent, released: boolean) => {
    const press = gesture.current;
    if (!press || press.released) return;
    if (!released && press.pageX !== event.nativeEvent.pageX) press.moved = true;
    press.pageX = event.nativeEvent.pageX;
    press.released = released;
    updateGesture(press);
  };

  /** Web keys on the focused timeline; the arrows are the chrome's own shortcuts. */
  const keys =
    Platform.OS === 'web'
      ? {
          onKeyDown: (event: { nativeEvent: object; preventDefault(): void }) => {
            if (disabled || duration <= 0) return;
            const key = (event.nativeEvent as { key?: string }).key;
            const from = held?.seconds ?? view.position;
            const to =
              key === 'Home'
                ? 0
                : key === 'End'
                  ? duration
                  : key === 'PageUp'
                    ? from + PAGE_SECONDS
                    : key === 'PageDown'
                      ? from - PAGE_SECONDS
                      : null;
            if (to === null) return;
            event.preventDefault();
            commit(to);
          },
        }
      : {};

  const step = (direction: -1 | 1, heldMs = 0) => {
    if (repeat.current && repeat.current.direction !== direction) stopRepeat();
    const multiplier = Math.min(10, 1 + Math.floor(heldMs / 500));
    const from = stepTarget.current ?? held?.seconds ?? stepFrom?.() ?? view.position;
    const next = Math.max(0, Math.min(duration, from + multiplier * (direction > 0 ? seekForward : -seekBack)));
    stepTarget.current = next;
    // Paint the step before React reconciles the preview bubble, thumbnail, and seek state.
    thumbX.value = scrubFraction(next, duration) * trackWidth;
    onActive(true);
    setTarget(next);
    cancelSettle();
    // Live steps retain offsets and settle in the window of the last step.
    const run = () => (live ? commit : latest.current.commit)(next);
    settle.current = { timer: setTimeout(run, SETTLE_MS), run };
  };

  const finishHold = () => {
    const running = repeat.current?.timer !== undefined;
    stopRepeat();
    if (running && stepTarget.current !== null) commit(stepTarget.current);
  };
  const onBackground = () => {
    // Before the first repeat, complete the focused down as a single tap.
    if (pendingPress.current) step(pendingPress.current.direction);
    stopRepeat();
    settle.current?.run();
  };
  const latest = useRef({ step, commit, finishHold });
  const runRepeat = (hold: TimelineHold) => {
    const tick = () => latest.current.step(hold.direction, performance.now() - hold.start);
    tick();
    hold.timer = setInterval(tick, 150);
  };
  const startRepeat = (direction: -1 | 1) => {
    if (repeat.current?.direction === direction) return;
    stopRepeat();
    repeat.current = { direction, start: performance.now() };
    runRepeat(repeat.current);
  };
  const refreshRepeat = (direction: -1 | 1) => {
    const hold = repeat.current;
    if (hold?.direction !== direction) return;
    if (hold.timer === undefined) runRepeat(hold);
    clearTimeout(hold.stale);
    hold.stale = setTimeout(() => {
      // Pause ticks but retain the original ramp until release or loss of ownership.
      clearInterval(hold.timer);
      hold.timer = undefined;
    }, STALE_REPEAT_MS);
  };
  useLayoutEffect(() => {
    latest.current = { step, commit, finishHold };
    if (remoteDisabled) finishHold();
    const target = {
      focused, disabled: remoteDisabled, pendingPress, step, startRepeat, refreshRepeat, stopRepeat, finishHold, onBackground,
    };
    remoteTimeline.current = target;
    return () => {
      if (remoteTimeline.current === target) remoteTimeline.current = null;
    };
  });

  useLayoutEffect(() => () => {
    latest.current.finishHold();
    gesture.current = null;
    cancelSettle();
  }, []);

  const boundedTarget = live || target === null ? target : Math.min(duration, target);
  const shown = boundedTarget ?? held?.seconds ?? view.position;
  const fraction = scrubFraction(shown, duration);
  const active = target !== null;
  useLayoutEffect(() => { thumbX.value = fraction * trackWidth; }, [fraction, thumbX, trackWidth]);
  const thumbScale = active || focused || look.still ? 1 : 0.85;
  const thumbMotion = useAnimatedStyle(() => ({
    transform: [{ translateX: thumbX.value }, { scale: thumbScale }],
  }));
  // The bubble: the drag or step target, and on TV where a step landed until the engine is there.
  const preview = disabled ? null : boundedTarget ?? (look.tv && focused ? held?.seconds ?? stepFrom?.() ?? null : null);
  // Keep the time label immediate. Wait for the preview to settle before asking
  // for a large sprite sheet, so a click or a held step can keep moving the clock.
  const [previewFrame, setPreviewFrame] = useState<{
    source: NonNullable<Props['thumbnail']>;
    seconds: number;
    frame: TrickplayFrame | null;
  } | null>(null);
  useEffect(() => {
    if (preview === null || !thumbnail) return;
    let unsubscribe: (() => void) | undefined;
    const refresh = () => setPreviewFrame({ source: thumbnail, seconds: preview, frame: thumbnail.frame(preview) });
    const timer = setTimeout(() => {
      unsubscribe = thumbnail.subscribe(refresh);
      refresh();
    }, 120);
    return () => {
      clearTimeout(timer);
      unsubscribe?.();
    };
  }, [preview, thumbnail]);
  const previewFraction = preview !== null && duration > 0 ? Math.max(0, Math.min(1, preview / duration)) : fraction;
  const bar = look.size(active || focused ? 6 : 4);
  const thumb = look.size(14);
  const height = look.size(look.tv ? 30 : 22);
  // On a phone or touch screen the timeline takes touches beyond its drawn row (44 points in
  // all, over the clock row below). Its bottom margin and its wrapper's top margin (in bars.tsx)
  // keep the layout as it was, and the wrapper contains the whole target.
  const reach = scrubberReach(look.tv, look.touch);
  const still = previewFrame?.source === thumbnail && previewFrame?.seconds === preview ? previewFrame.frame : null;
  // The last frame drawn stays mounted (unseen) between previews, so its sheet, a large image, is
  // decoded once rather than each time the bubble comes up.
  const lastStill = useRef<TrickplayFrame | null>(null);
  if (still) lastStill.current = still;
  const kept = still ?? lastStill.current;
  const frameWidth = look.size(look.tv ? 240 : 176);
  const bubbleWidth = Math.min(trackWidth || Infinity, still ? frameWidth : look.size(72));
  const labelLineHeight = look.size(17);
  const labelPadding = look.size(3);
  const previewGap = look.size(6);
  // The live delay notice occupies the strip directly above the track.
  const previewOffset = look.size(live ? 38 : 8);
  const clearance = preview === null ? 0 : scrubPreviewClearance(
    previewOffset, labelLineHeight + 2 * labelPadding,
    still ? bubbleWidth * still.height / still.width : 0, previewGap,
  );
  // Report the painted preview, including the focused TV bubble after a seek is committed.
  useLayoutEffect(() => { onPreviewClearance(clearance); }, [clearance, onPreviewClearance]);
  useLayoutEffect(() => () => onPreviewClearance(0), [onPreviewClearance]);
  return (
    <View
      ref={box}
      onLayout={event => setTrackWidth(event.nativeEvent.layout.width)}
      style={{
        height: height + reach.above + reach.below,
        justifyContent: 'center',
        ...(reach.above || reach.below ? { marginBottom: -reach.below, zIndex: 1 } : {}),
      }}
      onStartShouldSetResponderCapture={() => !disabled && duration > 0}
      onMoveShouldSetResponderCapture={() => !disabled && duration > 0}
      onResponderTerminationRequest={() => false}
      onResponderGrant={grant}
      onResponderMove={event => updatePointer(event, false)}
      onResponderRelease={event => updatePointer(event, true)}
      onResponderTerminate={cancelGesture}
    >
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={msg('ui.playbackPosition')}
        accessibilityValue={{ min: 0, max: Math.round(duration), now: Math.round(shown), text: say(shown) }}
        aria-valuemin={0}
        aria-valuemax={Math.round(duration)}
        aria-valuenow={Math.round(shown)}
        aria-valuetext={say(shown)}
        accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
        onAccessibilityAction={e =>
          commit(shown + (e.nativeEvent.actionName === 'increment' ? seekForward : -seekBack))
        }
        disabled={disabled || duration <= 0}
        focusable={(look.tv || Platform.OS === 'web') && !disabled && duration > 0}
        testID={SCRUBBER_TEST_ID}
        ref={pressRef}
        hasTVPreferredFocus={focus.hasTVPreferredFocus}
        onLayout={focus.onLayout}
        {...(Platform.OS === 'web' ? { dataSet: { velaFocus: 'timeline' } } : {})}
        onFocus={() => {
          if (REMOTE_TRACE) traceRemoteEntry({ src: 'js-scrubber', focused: true });
          setFocused(true);
          onFocusChange?.(true);
        }}
        onBlur={() => {
          if (REMOTE_TRACE) traceRemoteEntry({ src: 'js-scrubber', focused: false });
          onFocusChange?.(false);
          stopRepeat();
          setFocused(false);
          if (stepTarget.current !== null) commit(stepTarget.current);
        }}
        onPress={() => {
          if (stepTarget.current !== null) commit(stepTarget.current);
        }}
        style={{ position: 'absolute', left: 0, right: 0, top: reach.above, bottom: reach.below, justifyContent: 'center' }}
        {...keys}
      >
        <View style={{ height: bar, borderRadius: bar / 2, backgroundColor: live ? look.trackStrong : look.track, overflow: 'hidden' }}>
          {view.buffered.map((range, i) => (
            <View
              key={i}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${range.start * 100}%`,
                width: `${Math.max(0, range.end - range.start) * 100}%`,
                backgroundColor: look.trackStrong,
              }}
            />
          ))}
          <View
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              width: `${fraction * 100}%`,
              backgroundColor: live || (focused && look.tv) ? look.accent : look.ink,
            }}
          />
        </View>
        {view.chapters
          .filter(c => c.at > 0)
          .map(chapter => (
            <View
              key={chapter.id}
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: `${chapter.at * 100}%`,
                width: 2,
                height: bar,
                backgroundColor: look.page,
                opacity: 0.7,
              }}
            />
          ))}
        {live ? (
          // The live edge: a dot at the end of the window, lit while the picture is there.
          <View
            pointerEvents="none"
            testID="player-live-edge"
            style={{
              position: 'absolute', right: -look.size(4), width: look.size(8), height: look.size(8), borderRadius: look.size(4),
              backgroundColor: live.atEdge ? live.color : look.track, borderWidth: 1.5, borderColor: live.color,
            }}
          />
        ) : null}
        <Animated.View
          pointerEvents="none"
          style={[{
            position: 'absolute',
            left: trackWidth > 0 ? 0 : `${fraction * 100}%`,
            marginLeft: -thumb / 2,
            width: thumb,
            height: thumb,
            borderRadius: thumb / 2,
            backgroundColor: look.ink,
            boxShadow:
              active || focused ? `0px 0px 0px ${look.size(6)}px ${look.focusHalo}` : `0px 2px 10px ${look.shadow}`,
          }, thumbMotion]}
        />
      </Pressable>
      {preview !== null || kept ? (
        // One bubble, kept mounted while there is a frame to keep, unseen between previews.
        <View
          pointerEvents="none"
          testID={preview !== null ? 'player-scrub-bubble' : undefined}
          style={{
            position: 'absolute',
            bottom: reach.below + height + previewOffset,
            // Centred over the target, but kept over the timeline near either end.
            left: bubbleLeft(previewFraction, trackWidth, bubbleWidth),
            width: bubbleWidth,
            alignItems: 'center',
            gap: previewGap,
            opacity: preview !== null ? 1 : 0,
          }}
        >
          {kept ? (
            <View style={still ? undefined : { position: 'absolute', opacity: 0 }}>
              <FramePreview frame={kept} width={still ? bubbleWidth : frameWidth} radius={look.size(8)} background={look.raised} />
            </View>
          ) : null}
          {preview !== null ? (
            <Text
              numberOfLines={1}
              style={[
                look.text(13, 600),
                {
                  paddingHorizontal: look.size(8),
                  lineHeight: labelLineHeight,
                  includeFontPadding: false,
                  paddingVertical: labelPadding,
                  borderRadius: look.size(6),
                  backgroundColor: look.popover,
                  fontVariant: ['tabular-nums'],
                  overflow: 'hidden',
                },
              ]}
            >
              {say(preview)}
            </Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

/** One thumbnail of a trickplay sheet: the whole sheet drawn at scale, moved so that only the
 * frame's cell shows through a window the thumbnail's shape. */
function FramePreview({ frame, width, radius, background }: { frame: TrickplayFrame; width: number; radius: number; background: string }) {
  const height = (width * frame.height) / frame.width;
  // One source object per sheet, so a re-render never hands the image a new (large) source.
  const source = useMemo(() => ({ uri: frame.uri }), [frame.uri]);
  return (
    <View testID="player-scrub-frame" style={{ width, height, borderRadius: radius, overflow: 'hidden', backgroundColor: background }}>
      <Image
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
