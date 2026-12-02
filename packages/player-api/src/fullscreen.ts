export interface FullscreenHost {
  getActive(): boolean;
  toggle(): void | Promise<void>;
}

declare global {
  interface Window {
    __VELA_WINDOW_FULLSCREEN__?: FullscreenHost;
  }
}

/** Electron owns the window. Elsewhere the page owns the fullscreen element. */
export function fullscreenHost(target?: HTMLElement): FullscreenHost | undefined {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (window.__VELA_WINDOW_FULLSCREEN__) return window.__VELA_WINDOW_FULLSCREEN__;
  const element = target ?? document.documentElement;
  if (!document.fullscreenEnabled || !element?.requestFullscreen) return;
  return {
    getActive: () => !!document.fullscreenElement,
    toggle: () => document.fullscreenElement ? document.exitFullscreen() : element.requestFullscreen(),
  };
}
