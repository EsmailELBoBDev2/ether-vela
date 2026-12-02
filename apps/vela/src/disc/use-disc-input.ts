import { useEffect, useRef } from 'react';
import { pressed, useRemote } from '@vela/skin/src/widgets/player/remote';
import type { DiscKey } from '../../../../packages/protocol/disc';
import { mapKeyboardKey, mapRemoteKey } from '@vela/skin';

export function useDiscInput(active: boolean, handle: (key: DiscKey) => boolean, close: () => void) {
  const latest = useRef({ active, handle, close });
  latest.current = { active, handle, close };

  useRemote(event => {
    if (!latest.current.active || !pressed(event)) return;
    const key = mapRemoteKey(event.eventType);
    // Some remotes report Back through the remote emitter. The route's close action also
    // handles hardware Back and guards against both events arriving for the same press.
    if (key === 'back') latest.current.close();
    else if (key) latest.current.handle(key);
  });

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') return;
    const onKey = (event: KeyboardEvent) => {
      const { active, close, handle } = latest.current;
      if (!active || event.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      // Interactive controls keep their own Enter and Space handling.
      if ((event.key === 'Enter' || event.key === ' ') && target?.closest?.('button, [role="button"], input')) return;
      const key = mapKeyboardKey(event.key);
      if (key === 'back') close();
      else if (!key || !handle(key)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
}
