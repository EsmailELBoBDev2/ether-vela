import { createContext, useContext, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { findNodeHandle, View, type FocusEvent, type ViewProps } from 'react-native';
import { focusOn, type Focusable } from './escape';
import { holdBack } from './menu-key';
import { ScreenActive } from './screen-active';
import { sectionBackTarget } from './section-back-policy';
import { isTvFocus } from './tv-focus';

function sectionBack() {
  let activePage: string | null = null;
  let focus: { page: string; tag: number } | undefined;
  let release: (() => void) | undefined;
  let frame: number | undefined;
  const targets = new Map<Focusable, { page: string | null; kind: 'tab' | 'navigation'; tag: number | null }>();
  const scrollers = new Map<() => void, string>();
  const suspended = new Set<string>();

  const header = () => {
    let tab: Focusable | undefined;
    let navigation: Focusable | undefined;
    let current: Focusable | null = null;
    for (const [target, entry] of targets) {
      if (entry.kind === 'tab' && (entry.page === null || entry.page === activePage)) tab = target;
      if (entry.kind === 'navigation') navigation = target;
      if (focus && entry.tag === focus.tag) current = target;
    }
    return { tab, navigation, current };
  };
  const destination = (contentFocused: boolean) => sectionBackTarget({
    active: activePage !== null && !suspended.has(activePage), contentFocused, ...header(),
  });
  const canJump = () => frame === undefined && destination(!!focus && focus.page === activePage);
  const update = () => {
    if (canJump()) {
      release ??= holdBack(back, { fallback: 'section' });
    } else if (release) {
      release();
      release = undefined;
    }
  };
  const back = () => {
    if (!canJump()) return false;
    const page = activePage;
    focus = undefined;
    update();
    // Reveal an in-page header before asking the native focus engine for its tab.
    for (const [top, owner] of scrollers) if (owner === page) top();
    frame = requestAnimationFrame(() => {
      frame = undefined;
      if (activePage !== page) return;
      // Scrolling can redraw the header. Use the currently mounted control.
      const target = destination(true);
      if (target) focusOn(target);
      update();
    });
    return true;
  };

  return {
    focusNavigation() {
      if (activePage === null) return false;
      const { navigation } = header();
      if (!navigation) return false;
      focusOn(navigation);
      return true;
    },
    active(page: string | null) {
      activePage = page;
      if (focus?.page !== page) focus = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
      update();
    },
    focused(page: string, tag: number) {
      focus = { page, tag };
      update();
    },
    blurred(page: string, tag: number) {
      if (focus?.page !== page || focus.tag !== tag) return;
      focus = undefined;
      update();
    },
    target(target: Focusable, kind: 'tab' | 'navigation', page: string | null) {
      if (!target.requestTVFocus && !target.focus) return;
      targets.set(target, { kind, page, tag: findNodeHandle(target as Parameters<typeof findNodeHandle>[0]) ?? null });
      update();
      return () => {
        targets.delete(target);
        update();
      };
    },
    scroll(page: string, top: () => void) {
      scrollers.set(top, page);
      return () => { scrollers.delete(top); };
    },
    suspend(page: string) {
      suspended.add(page);
      update();
      return () => { suspended.delete(page); update(); };
    },
  };
}

const SectionBack = createContext<ReturnType<typeof sectionBack> | null>(null);
const SectionPage = createContext<string | null>(null);

/** An inner Back owner can hand focus to the active shell without changing its own scroll. */
export function useSectionNavigationFocus() {
  return useContext(SectionBack)?.focusNavigation;
}

export function SectionBackScope({ page, active, children }: { page: string; active: boolean; children: ReactNode }) {
  const scope = useMemo(() => isTvFocus() ? sectionBack() : null, []);
  useLayoutEffect(() => {
    scope?.active(active ? page : null);
    return () => scope?.active(null);
  }, [scope, page, active]);
  return <SectionBack.Provider value={scope}>{children}</SectionBack.Provider>;
}

export function SectionBackContent({ page, children }: { page: string; children: ReactNode }) {
  const scope = useContext(SectionBack);
  if (!scope) return children;
  const tag = (event: FocusEvent) => event.nativeEvent.target ?? findNodeHandle(event.target);
  const events: ViewProps = {
    onFocus: event => { const id = tag(event); if (id !== null) scope.focused(page, id); },
    onBlur: event => { const id = tag(event); if (id !== null) scope.blurred(page, id); },
  };
  return <SectionPage.Provider value={page}>
    <View {...events} style={{ flex: 1 }}>{children}</View>
  </SectionPage.Provider>;
}

export function useSectionBackTarget(kind: 'tab' | 'navigation') {
  const scope = useContext(SectionBack);
  const page = useContext(SectionPage);
  const active = useContext(ScreenActive);
  return useMemo(() => scope && active && (kind === 'tab' || page === null)
    ? (target: Focusable) => scope.target(target, kind, page) : undefined,
    [scope, active, kind, page]);
}

/** An inner page that owns route history keeps its existing Back behavior. */
export function useSectionBackSuspended(suspended: boolean) {
  const scope = useContext(SectionBack);
  const page = useContext(SectionPage);
  useLayoutEffect(() => {
    if (scope && page && suspended) return scope.suspend(page);
  }, [scope, page, suspended]);
}

export function useSectionBackTop(enabled: boolean, top: () => void) {
  const scope = useContext(SectionBack);
  const page = useContext(SectionPage);
  const active = useContext(ScreenActive);
  useLayoutEffect(() => {
    if (scope && page && enabled && active) return scope.scroll(page, top);
  }, [scope, page, enabled, active, top]);
}
