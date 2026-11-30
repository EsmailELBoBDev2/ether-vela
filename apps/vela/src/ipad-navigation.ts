interface Size {
  width: number;
  height: number;
}

export function iPadNavigationTop(window: Size, screen: Size, safeTop: number, cornerTop: number): number {
  // React Native reports both sizes in the current orientation, using the window's display.
  // A smaller scene can have rounded window corners and window controls above the usual safe area.
  const windowed = window.width < screen.width || window.height < screen.height;
  return windowed ? Math.max(safeTop, cornerTop) : safeTop;
}
