interface ToastPlacementInput {
  pathname: string;
  photoFullscreen: boolean;
  titleControlsBottoms?: readonly number[];
  sectionTop: number;
  titleFallbackBottom: number;
  clearance: number;
}

/** Clear the title controls and defer alerts in fullscreen photos or library management pages. */
export function surfaceToastPlacement({
  pathname, photoFullscreen, titleControlsBottoms, sectionTop, titleFallbackBottom, clearance,
}: ToastPlacementInput): { top: number; deferred: boolean } {
  const title = pathname.startsWith('/title/');
  const chrome = titleControlsBottoms?.length ? Math.max(...titleControlsBottoms) : titleFallbackBottom;
  return {
    top: title ? Math.max(sectionTop, chrome + clearance) : sectionTop,
    deferred: (title && photoFullscreen) || pathname === '/downloads' || pathname === '/libraries',
  };
}
