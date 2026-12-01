/** What to do after the routes and open overlays have had their chance to handle Back. */
export function exitBack({ leavesApp, enabled, canGoBack, overlayOpen, confirming }: {
  leavesApp: boolean;
  enabled: boolean;
  canGoBack: boolean;
  overlayOpen: boolean;
  confirming: boolean;
}): 'pass' | 'confirm' | 'dismiss' {
  if (confirming) return 'dismiss';
  if (!leavesApp || !enabled || canGoBack || overlayOpen) return 'pass';
  return 'confirm';
}
