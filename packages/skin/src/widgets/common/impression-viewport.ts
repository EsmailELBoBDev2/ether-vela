import { createContext } from 'react';
import { AppState, Dimensions, Platform, type HostInstance } from 'react-native';
import { IMPRESSION_RATIO, ImpressionDwell, intersection, inViewport, type Bounds } from './impression-dwell';

export interface ImpressionClip {
  node(): HostInstance | null | undefined;
  parent: ImpressionClip | null;
}

export const ImpressionClips = createContext<ImpressionClip | null>(null);

interface Target {
  dwell: ImpressionDwell;
  report(): void;
  sample(at: number, measure: Measure, viewport: ReadViewport): void;
}

const web = Platform.OS === 'web';
const SAMPLE_MS = 200;
const targets = new Set<Target>();
const elements = new Map<Element, { target: Target; visible: boolean }>();
let observer: IntersectionObserver | undefined;
let timer: ReturnType<typeof setInterval> | undefined;
let unsubscribe: (() => void) | undefined;
let generation = 0;

function foreground() {
  return web ? document.visibilityState === 'visible' : AppState.currentState === 'active';
}

function foregroundChanged() {
  generation++;
  if (timer !== undefined) clearInterval(timer);
  timer = undefined;
  observer?.disconnect();
  for (const { target } of elements.values()) target.dwell.sample(false, 0);
  for (const target of targets) target.dwell.sample(false, 0);
  if (!foreground()) return;
  for (const [element, entry] of elements) {
    entry.visible = false;
    observer?.observe(element);
  }
  timer = setInterval(sample, SAMPLE_MS);
}

type Measure = (node: HostInstance) => Promise<Bounds>;
type ReadViewport = (clip: ImpressionClip | null) => Promise<Bounds | null>;

function sample() {
  if (!foreground()) return;
  const now = performance.now();
  if (web) {
    for (const { target, visible } of elements.values()) {
      if (target.dwell.sample(visible, now)) target.report();
    }
    return;
  }

  const { width, height } = Dimensions.get('window');
  const window = { x: 0, y: 0, width, height };
  // Each scroll viewport is measured once per sample, even with many cards in its row.
  const measured = new Map<HostInstance, Promise<Bounds>>();
  const measure: Measure = node => {
    let bounds = measured.get(node);
    if (!bounds) {
      bounds = new Promise(resolve => node.measureInWindow((x, y, width, height) => resolve({ x, y, width, height })));
      measured.set(node, bounds);
    }
    return bounds;
  };
  const clips = new Map<ImpressionClip | null, Promise<Bounds | null>>([[null, Promise.resolve(window)]]);
  const viewport: ReadViewport = clip => {
    const prior = clips.get(clip);
    if (prior) return prior;
    const node = clip?.node();
    const bounds = clip && node
      ? viewport(clip.parent).then(async outer => {
        if (!outer) return null;
        const visible = intersection(outer, await measure(node));
        return visible.width > 0 && visible.height > 0 ? visible : null;
      })
      : Promise.resolve(null);
    clips.set(clip, bounds);
    return bounds;
  };
  for (const target of targets) target.sample(now, measure, viewport);
}

export function observeImpression(node: HostInstance, clip: ImpressionClip | null, report: () => void): () => void {
  let stopped = false;
  let lastSample = -Infinity;
  const element = web ? node as unknown as Element : null;
  const target: Target = {
    dwell: new ImpressionDwell(),
    report() { stop(); report(); },
    sample(at, measure, viewport) {
      const sampledGeneration = generation;
      void viewport(clip).then(async bounds => {
        // Measure the rail first. An offscreen rail can contain many pre-mounted cards.
        if (stopped || generation !== sampledGeneration) return;
        const visible = bounds ? inViewport(await measure(node), bounds) : false;
        if (stopped || generation !== sampledGeneration || !foreground() || at <= lastSample) return;
        if (at - lastSample > SAMPLE_MS * 2) target.dwell.sample(false, at);
        lastSample = at;
        if (target.dwell.sample(visible, at)) target.report();
      });
    },
  };

  function stop() {
    if (stopped) return;
    stopped = true;
    targets.delete(target);
    if (element) {
      observer?.unobserve(element);
      elements.delete(element);
    }
    if (!targets.size && !elements.size) {
      unsubscribe?.();
      unsubscribe = undefined;
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
    }
  }

  if (element) {
    if (typeof IntersectionObserver === 'undefined') return stop;
    observer ??= new IntersectionObserver(entries => {
      for (const entry of entries) {
        const watched = elements.get(entry.target);
        if (!watched) continue;
        watched.visible = entry.isIntersecting && entry.intersectionRatio >= IMPRESSION_RATIO;
        watched.target.dwell.sample(watched.visible, entry.time);
      }
    }, { threshold: IMPRESSION_RATIO });
    elements.set(element, { target, visible: false });
    if (foreground()) observer.observe(element);
  } else {
    targets.add(target);
  }
  if (!unsubscribe) {
    if (web) {
      document.addEventListener('visibilitychange', foregroundChanged);
      unsubscribe = () => document.removeEventListener('visibilitychange', foregroundChanged);
    } else {
      const subscription = AppState.addEventListener('change', foregroundChanged);
      unsubscribe = () => subscription.remove();
    }
    foregroundChanged();
  }
  return stop;
}
