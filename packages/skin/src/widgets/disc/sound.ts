// Sound playback helper for disc menu button effects (selectSound / activateSound) and menu audio.
import type { MenuScene } from '@vela/core';

/** Host-provided or default short-clip sound player. Returning a stop callback stops looping audio. */
export type DiscSceneSoundPlayer = (url: string, options?: { loop?: boolean }) => (() => void) | void;

/** Look up a sound key in `scene.sounds` (returns undefined when absent or empty). */
export function resolveSoundUrl(scene: Pick<MenuScene, 'sounds'>, soundKey: string | undefined): string | undefined {
  if (!soundKey || !scene.sounds) return undefined;
  const url = scene.sounds[soundKey];
  return typeof url === 'string' && url.length > 0 ? url : undefined;
}

interface HtmlAudioLike {
  loop: boolean;
  preload: string;
  play(): Promise<unknown> | void;
  pause(): void;
  removeAttribute?(name: string): void;
  load?(): void;
}

type AudioCtor = new (url?: string) => HtmlAudioLike;

/**
 * Default sound facility when a host does not pass `playSound`: uses feature-detected HTML Audio
 * (available in browsers and desktop web shells) and is a safe no-op where absent.
 */
export function createDefaultSoundPlayer(): DiscSceneSoundPlayer {
  return (url, options) => {
    const Ctor = (globalThis as { Audio?: AudioCtor }).Audio;
    if (typeof Ctor !== 'function' || !url) return undefined;
    try {
      const audio = new Ctor(url);
      audio.loop = Boolean(options?.loop);
      audio.preload = 'auto';
      const pending = audio.play();
      if (pending && typeof (pending as Promise<unknown>).catch === 'function') {
        void (pending as Promise<unknown>).catch(() => undefined);
      }
      return () => {
        try {
          audio.pause();
          audio.removeAttribute?.('src');
          audio.load?.();
        } catch {
          // Ignore teardown errors on partially loaded audio elements.
        }
      };
    } catch {
      return undefined;
    }
  };
}
