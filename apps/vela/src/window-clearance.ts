interface Size {
  width: number;
  height: number;
}

export function windowTopClearance(window: Size, screen: Size, safeTop: number, cornerTop: number): number {
  // React Native reports both sizes in the current orientation, using the window's display.
  // A smaller scene can have rounded window corners and window controls above the usual safe area.
  const windowed = window.width < screen.width || window.height < screen.height;
  return windowed ? Math.max(safeTop, cornerTop) : safeTop;
}

/** Some television hosts report no overscan inset. Keep controls inside the title-safe area there. */
export function televisionTopClearance(safeTop: number, height: number): number {
  return safeTop || Math.ceil(height * 0.05);
}
