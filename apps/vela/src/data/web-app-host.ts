import type { TvHostFacts } from '@vela/skin/src/tv-focus';

/** Facts supplied before the shared bundle starts in an installed web app. */
export interface WebAppHost {
  name: string;
  pointer: boolean;
  tv: TvHostFacts;
  externalAuthPopup: boolean;
  nativeVideoCodecs: readonly string[];
  exit(): void;
}

export function webAppHost(): WebAppHost | undefined {
  return (globalThis as { __VELA_WEB_APP_HOST__?: WebAppHost }).__VELA_WEB_APP_HOST__;
}
