import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import type { NextEpisode } from './context';
import { dismissUpNext, playbackActivity, tickUpNext, UP_NEXT_INITIAL, type EndIn, type UpNextStart, type UpNextState } from './up-next-model';

interface Options {
  titleId: string;
  next: NextEpisode | null;
  eligible: boolean;
  busy: boolean;
  startSource: UpNextStart['source'] | null;
  /** For a fallback card: the title's time left at the reported position, and the playback rate. */
  endInMs?: number | null;
  rate?: number;
  /** The rate, the end and the count of explicit seeks behind endInMs (see EndIn). */
  basis?: string;
  playing: boolean;
  ended: boolean;
  promptAfter: number;
  countdownMs: number;
  pause(): void;
  resume(): void;
}

export function useUpNext(options: Options) {
  const [foreground, setForeground] = useState(() => !AppState.currentState || AppState.currentState === 'active');
  useEffect(() => {
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => subscription?.remove();
  }, []);

  const { titleId, next, eligible, busy, playing, ended, startSource, endInMs = null, rate = 1, basis, promptAfter, countdownMs } = options;
  const available = !!next && eligible && foreground && !busy;
  // When the reported time left was seen. A pause, a busy timeline or a rate change starts a new reading too.
  const reading = useRef<{ key: string; endIn: EndIn | null }>({ key: '', endIn: null });
  const readingKey = `${endInMs}|${rate}|${playing}|${available}|${basis}`;
  if (reading.current.key !== readingKey) {
    reading.current = { key: readingKey, endIn: endInMs === null ? null : { ms: endInMs, at: performance.now(), rate, basis } };
  }
  const endIn = reading.current.endIn;
  const streak = useRef(0);
  const advancingTo = useRef('');
  const previousTitle = useRef(titleId);
  const [entry, setEntry] = useState<{ titleId: string; model: UpNextState }>({ titleId, model: UP_NEXT_INITIAL });
  const model = entry.titleId === titleId ? entry.model : UP_NEXT_INITIAL;
  const current = useRef(model);
  current.current = model;
  const latest = useRef(options);
  latest.current = options;
  const update = (value: UpNextState) => {
    current.current = value;
    setEntry({ titleId, model: value });
  };
  const activity = () => { streak.current = playbackActivity(streak.current, 'input'); };
  const advance = (automatic: boolean, completeEpisode = automatic) => {
    if (!next || advancingTo.current) return;
    advancingTo.current = next.episode.id;
    streak.current = playbackActivity(streak.current, automatic ? 'autoplay' : 'input');
    update(dismissUpNext(current.current));
    next.play(completeEpisode);
  };

  useLayoutEffect(() => {
    if (previousTitle.current === titleId) return;
    if (advancingTo.current !== titleId) activity();
    advancingTo.current = '';
    previousTitle.current = titleId;
    // Commit the new identity even if the viewer navigates back to the prior episode.
    update(UP_NEXT_INITIAL);
  }, [titleId]);

  useLayoutEffect(() => {
    const evaluate = () => {
      const before = current.current;
      const after = tickUpNext(before, { now: performance.now(), available, playing, ended, startSource, endIn, promptAfter, countdownMs, streak: streak.current });
      if (before === after) return;
      if (after.phase === 'confirm' && !ended) latest.current.pause();
      if (after.phase === 'advance') advance(true);
      else update(after);
    };
    evaluate();
    if (model.clock.startedAt === null || !available || !playing) return;
    const deadline = model.clock.startedAt + model.clock.remainingMs;
    const timer = setTimeout(evaluate, Math.max(1, Math.ceil(deadline - performance.now())));
    return () => clearTimeout(timer);
  }, [titleId, next, available, playing, ended, startSource, endIn, promptAfter, countdownMs, model]);

  const showing = available && (model.phase === 'confirm' || (startSource && model.phase === 'counting'));
  return {
    foreground,
    pending: !!advancingTo.current || (!!next && eligible && model.phase !== 'dismissed'),
    card: showing && next ? {
      episode: next.episode,
      deadline: model.clock.startedAt === null ? null : model.clock.startedAt + model.clock.remainingMs,
      remainingMs: model.clock.remainingMs,
      countdownMs: model.clock.durationMs,
      waitingForEnd: startSource === 'fallback' && model.clock.startedAt === null && model.clock.remainingMs === 0,
      prompt: model.phase === 'confirm',
      play: () => advance(false, true),
      dismiss: () => {
        activity();
        update(dismissUpNext(current.current));
        if (model.phase === 'confirm' && !ended) latest.current.resume();
      },
    } : null,
    activity,
    manualAdvance: () => advance(false),
  };
}
