import { useCallback, useEffect, useRef, useState } from 'react';
import { BackHandler } from 'react-native';
import { msg } from '@vela/core';
import { HostContext, type SkinHost } from '@vela/skin/src/host';
import { holdBack } from '@vela/skin/src/menu-key';
import { ConfirmDialog } from '@vela/skin/src/widgets/common/confirm';
import { exitConfirmationRequired, rootBackLeavesApp } from './data/platform';
import { preferences } from './data/preferences';
import { exitBack } from './exit-back';
import { router } from './router';

const PREFERENCE = 'confirm-exit';

export function useExitPreference() {
  const [enabled, setEnabled] = useState(() => {
    if (!rootBackLeavesApp || exitConfirmationRequired) return true;
    try { return preferences.get(PREFERENCE) !== 'off'; } catch { return true; }
  });
  const toggle = useCallback(() => {
    if (!rootBackLeavesApp || exitConfirmationRequired) return;
    const next = !enabled;
    setEnabled(next);
    try { preferences.set(PREFERENCE, next ? 'on' : 'off'); } catch { /* Kept for this run only. */ }
  }, [enabled]);
  return [enabled, toggle] as const;
}

export function ExitConfirmation({ host, enabled, overlayOpen }: {
  host: SkinHost | null;
  enabled: boolean;
  overlayOpen: boolean;
}) {
  const [open, setOpen] = useState(false);
  // A second Back can arrive before the native modal takes over the key.
  const confirming = useRef(false);
  const dismiss = useCallback(() => {
    confirming.current = false;
    setOpen(false);
  }, []);
  useEffect(() => {
    if (!rootBackLeavesApp || !enabled || overlayOpen || !host) return;
    return holdBack(() => {
      const decision = exitBack({
        leavesApp: rootBackLeavesApp, enabled, canGoBack: router.canGoBack(), overlayOpen,
        confirming: confirming.current,
      });
      if (decision === 'pass') return false;
      if (decision === 'dismiss') dismiss();
      else {
        confirming.current = true;
        setOpen(true);
      }
      return true;
    }, { fallback: true });
  }, [enabled, overlayOpen, !!host, dismiss]);
  if (!open || !host) return null;
  return (
    <HostContext.Provider value={host}>
      <ConfirmDialog title={msg('ui.exitQuestion')} action={msg('ui.exit')} onCancel={dismiss} onConfirm={() => {
        dismiss();
        BackHandler.exitApp();
      }} />
    </HostContext.Provider>
  );
}
