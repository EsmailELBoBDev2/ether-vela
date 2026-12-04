// The view state documents read beside the data: open flags (menus, panels),
// the hero on show (rotating every 9 seconds unless motion is reduced, a
// query is open or the hero's trailer is playing), and the system's reduced-motion setting.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { shouldRotateHero } from '@vela/skin/src/hero-rotation';
import { heroOnShow } from './navigation';

const HERO_SECONDS = 9;

export interface ViewState {
  flags: string[];
  setFlag(flag: string, on: boolean): void;
  toggleFlag(flag: string): void;
  /** Open this flag alone (keep- flags stay); pressed again it closes. */
  onlyFlag(flag: string): void;
  resetFlags(): void;
  heroIndex: number;
  /** The hero on show held past Home's hero slots until the rotation moves on (heroOnShow). */
  heldHero?: string;
  setHeroIndex(index: number): void;
  stepHero(direction: -1 | 1): void;
  still: boolean;
}

/** `heroesOf`: the titles of the heroes Home shows, in order, holding the one given (heroOnShow). */
export function useViewState(heroesOf: (held?: string) => readonly string[], query: string, heroPreviewing: boolean, onHome = true): ViewState {
  const [flags, setFlags] = useState<string[]>([]);
  const [chosenHero, setHeroIndex] = useState(0);
  const [held, setHeld] = useState<string>();
  let heroIds = heroesOf(held);
  // The hero on show is a title: when the heroes shown change (a library named late places another
  // title ahead of it), it stays on that title, or goes to the first when it is no longer shown.
  const [shownIds, setShownIds] = useState(heroIds);
  let heroIndex = chosenHero;
  let holding = held;
  // A hero held past the slots goes once the rotation moves on from it, or once it is hidden.
  if (holding !== undefined && heroIds[chosenHero % Math.max(1, heroIds.length)] !== holding) {
    holding = undefined;
    heroIds = heroesOf();
    setHeld(undefined);
  }
  if (shownIds.length !== heroIds.length || shownIds.some((id, index) => id !== heroIds[index])) {
    const next = heroOnShow(shownIds, chosenHero, heroesOf);
    heroIds = next.ids;
    heroIndex = next.index;
    setShownIds(heroIds);
    if (next.held !== holding) setHeld(next.held);
    holding = next.held;
    if (heroIndex !== chosenHero) setHeroIndex(heroIndex);
  }
  const heroCount = heroIds.length;
  const stepHero = useCallback((direction: -1 | 1) => {
    if (heroCount > 1) setHeroIndex(current => (current + direction + heroCount) % heroCount);
  }, [heroCount]);
  const [still, setStill] = useState(false);

  useEffect(() => {
    void AccessibilityInfo.isReduceMotionEnabled().then(setStill);
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => subscription.remove();
  }, []);

  // A playing hero trailer holds the hero on show, as compiled Cinematic did; rotation resumes when it stops.
  const rotating = shouldRotateHero({ onHome, heroCount, still, query, heroPreviewing, flags });
  useEffect(() => {
    if (!rotating) return;
    const timer = setInterval(() => setHeroIndex(i => (i + 1) % heroCount), HERO_SECONDS * 1000);
    return () => clearInterval(timer);
  }, [rotating, heroCount, heroIndex]);

  const setFlag = useCallback((flag: string, on: boolean) => {
    setFlags(list => {
      if (on) return list.includes(flag) ? list : [...list, flag];
      // An unchanged list stays the same value: every route's host follows it.
      return list.includes(flag) ? list.filter(f => f !== flag) : list;
    });
  }, []);
  const toggleFlag = useCallback((flag: string) => {
    setFlags(list => (list.includes(flag) ? list.filter(f => f !== flag) : [...list, flag]));
  }, []);
  const onlyFlag = useCallback((flag: string) => {
    setFlags(list => (list.includes(flag) ? list.filter(f => f !== flag) : [...list.filter(f => f.startsWith('keep-')), flag]));
  }, []);
  const resetFlags = useCallback(() => setFlags(list => list.every(f => f.startsWith('keep-')) ? list : list.filter(f => f.startsWith('keep-'))), []);

  return useMemo(() => ({
    flags,
    setFlag,
    toggleFlag,
    onlyFlag,
    resetFlags,
    heroIndex: heroCount ? heroIndex % heroCount : 0,
    heldHero: holding,
    setHeroIndex, stepHero,
    still,
  }), [flags, setFlag, toggleFlag, onlyFlag, resetFlags, heroCount, heroIndex, holding, stepHero, still]);
}
