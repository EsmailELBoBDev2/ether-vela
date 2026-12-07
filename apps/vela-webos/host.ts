import { remoteKey } from './remote';
import type { WebAppHost } from '../vela/src/data/web-app-host';

declare const PalmSystem: { platformBack?(): void } | undefined;

const host: WebAppHost = {
  name: 'LG webOS TV',
  pointer: true,
  tv: { tvFocus: 'none', tvFormFactor: true, tvKeyboard: false },
  externalAuthPopup: false,
  nativeVideoCodecs: ['hevc'],
  exit() {
    if (typeof PalmSystem !== 'undefined' && typeof PalmSystem.platformBack === 'function') {
      PalmSystem.platformBack();
    } else window.close();
  },
};

Object.assign(window, { __VELA_WEB_APP_HOST__: host });

for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(type, event => {
    const key = remoteKey(event.keyCode);
    if (!key) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (key === 'Escape' && event.repeat) return;
    const normalized = new KeyboardEvent(type, { key, bubbles: true, cancelable: true, repeat: event.repeat });
    if ((event.target ?? window).dispatchEvent(normalized) && type === 'keydown' && key === 'Escape') {
      window.dispatchEvent(new Event('vela:host-back'));
    }
  }, true);
}
