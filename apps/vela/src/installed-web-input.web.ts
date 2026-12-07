import { useEffect } from 'react';
import { router } from './router';
import { webAppHost } from './data/web-app-host';
import { isDirection, nextDirectionalTarget } from './installed-web-focus';

const focusable = 'a[href], button, input, select, textarea, [tabindex]';
const blocked = '[inert], [aria-hidden="true"], [aria-disabled="true"], :disabled';

function center(el: Element) {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
}

function move(event: KeyboardEvent) {
  if (!isDirection(event.key) || event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
  const current = document.activeElement;
  if (current?.matches('input, select, textarea, [contenteditable="true"]')) return;
  const scope: Document | Element = current?.closest('[aria-modal="true"]')
    ?? Array.from(document.querySelectorAll('[aria-modal="true"]')).reverse().find(el => !el.closest(blocked) && el.getClientRects().length)
    ?? document;
  const targets = Array.from(scope.querySelectorAll<HTMLElement>(focusable)).filter(el =>
    el !== current && el.tabIndex >= 0 && !el.closest(blocked)
    && el.getClientRects().length && getComputedStyle(el).visibility === 'visible',
  );
  const target = current && current !== document.body && scope.contains(current)
    ? nextDirectionalTarget(center(current), event.key, targets, center)
    : targets[0];
  if (target) {
    event.preventDefault();
    target.focus();
  }
}

export function useInstalledWebInput() {
  useEffect(() => {
    const host = webAppHost();
    if (!host) return;
    const back = () => {
      if (router.canGoBack()) router.back();
      else host.exit();
    };
    // Existing controls get first refusal, including shelves and playback shortcuts.
    const direction = (event: KeyboardEvent) => {
      if (!isDirection(event.key)) return;
      // Later window listeners can still handle the key before the default action.
      queueMicrotask(() => { if (!event.defaultPrevented) move(event); });
    };
    window.addEventListener('vela:host-back', back);
    window.addEventListener('keydown', direction);
    return () => {
      window.removeEventListener('vela:host-back', back);
      window.removeEventListener('keydown', direction);
    };
  }, []);
}
