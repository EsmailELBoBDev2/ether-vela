export type SectionRoute = { route: 'home' | 'library' | 'live' | 'calendar' | 'screen'; entry: string };

/** Use the section navigator's active route, rather than a parent's pending pathname. */
export function sectionRoute(name: string | undefined, id: unknown): SectionRoute | null {
  if (name === 'index') return { route: 'home', entry: 'home' };
  if (name === 'calendar') return { route: 'calendar', entry: 'calendar' };
  if (name === 'live') return { route: 'live', entry: 'live' };
  if (name === 'library/[id]' && typeof id === 'string' && id) return { route: 'library', entry: id };
  if (name === 'screen/[id]' && typeof id === 'string' && id) return { route: 'screen', entry: id };
  return null;
}

/** Retained native navigators may still report focus under a fullscreen modal.
 * Section activity also follows the visible URL, on touch devices as on TV. */
export function sectionPathVisible(path: string): boolean {
  return path === '/' || path === '/live' || path === '/calendar' || path.startsWith('/library/') || /^\/screen\/[^/]+\/?$/.test(path);
}

/** Touch sections are rendered directly rather than as navigator descriptors; their
 * visible path owns activity. TV still waits for native focus before taking focus. */
export function sectionIsActive(path: string, navigationFocused: boolean, tv: boolean): boolean {
  return sectionPathVisible(path) && (!tv || navigationFocused);
}

/** Classify the visible section's history for Back. A page inside a section can pop to its
 * predecessor. A section root can return to Home, and Home leaves Back to the host. */
export function sectionBack(routes: readonly { name: string; params?: object }[], index: number): 'back' | 'home' | null {
  const id = (route: { params?: object } | undefined) => (route?.params as { id?: unknown } | undefined)?.id;
  const top = routes[index];
  const section = sectionRoute(top?.name, id(top));
  if (!section || section.route === 'home') return null;
  const below = index > 0 ? sectionRoute(routes[index - 1]?.name, id(routes[index - 1])) : null;
  return below?.route === section.route && below.entry === section.entry ? 'back' : 'home';
}

/** Provide Home navigation when the host cannot supply it through native Back history. */
export function sectionReturnsHome(route: SectionRoute['route'], { systemTv, guidedTvNeedsFallback, backLeavesApp }: {
  systemTv: boolean;
  guidedTvNeedsFallback: boolean;
  backLeavesApp: boolean;
}): boolean {
  return route !== 'home' && (systemTv || guidedTvNeedsFallback
    || backLeavesApp && (route === 'screen' || route === 'calendar'));
}

/** Commit the selected route urgently. Retained scenes can paint their last host while
 * DocumentScreen defers its content update and focus-dependent rendering. */
export function switchSection(go: (options: { inTransition: false }) => void): void {
  go({ inTransition: false });
}
