import { createNavigationContainerRef, StackActions, useRoute } from '@react-navigation/native';
import { useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';

export { useFocusEffect, useIsFocused, useNavigation, usePreventRemove } from '@react-navigation/native';

type Params = Record<string, string | string[] | undefined>;
export type Href = string | { pathname: string; params?: Params };
export const navigation = createNavigationContainerRef<Record<string, Params | undefined>>();
export const routes = [
  '/', '/sign-in', '/connect', '/library/[id]', '/title/[id]', '/watch/[id]',
  '/search', '/row/[id]', '/person', '/collection/[id]',
  '/screen/[id]/[page]', '/game/[id]', '/playlists', '/libraries', '/multiview',
] as const;

function target(href: Href) {
  if (typeof href !== 'string') return { name: href.pathname, params: href.params };
  const [pathname, query = ''] = href.split('?');
  const parts = pathname.split('/');
  const params: Params = Object.fromEntries(new URLSearchParams(query).entries());
  const name = routes.find(route => {
    const template = route.split('/');
    return template.length === parts.length && template.every((part, index) => /^\[.+\]$/.test(part) || part === parts[index]);
  }) ?? pathname;
  name.split('/').forEach((part, index) => {
    if (/^\[.+\]$/.test(part)) params[part.slice(1, -1)] = decodeURIComponent(parts[index]);
  });
  return { name, params };
}

function dispatch(action: 'push' | 'replace' | 'popTo', href: Href) {
  const { name, params } = target(href);
  if (!navigation.isReady() || !routes.some(route => route === name)) return;
  navigation.dispatch(StackActions[action](name, params));
}

export const router = {
  push: (href: Href) => dispatch('push', href),
  navigate: (href: Href) => {
    const { name, params } = target(href);
    if (navigation.isReady() && routes.some(route => route === name)) navigation.navigate(name, params);
  },
  replace: (href: Href) => dispatch('replace', href),
  dismissTo: (href: Href) => dispatch('popTo', href),
  dismiss: () => { if (navigation.canGoBack()) navigation.goBack(); },
  dismissAll: () => { if (navigation.isReady()) navigation.dispatch(StackActions.popToTop()); },
  back: () => { if (navigation.canGoBack()) navigation.goBack(); },
  canGoBack: () => navigation.isReady() && navigation.canGoBack(),
  canDismiss: () => navigation.isReady() && navigation.canGoBack(),
  setParams: (params: Params) => { if (navigation.isReady()) navigation.setParams(params); },
};

export function usePathname() {
  return useSyncExternalStore(
    subscribe,
    () => {
      if (!navigation.isReady()) return '/sign-in';
      const route = navigation.getCurrentRoute();
      if (!route) return '/sign-in';
      const params = route.params as Params | undefined;
      return route.name.replace(/\[([^\]]+)\]/g, (_, key: string) => encodeURIComponent(String(params?.[key] ?? '')));
    },
  );
}

function subscribe(update: () => void) {
  const ready = navigation.addListener('ready', update);
  const state = navigation.addListener('state', update);
  return () => { ready(); state(); };
}

export function useLocalSearchParams<T>() {
  return (useRoute().params ?? {}) as T;
}

export function Redirect({ href }: { href: Href }) {
  useEffect(() => {
    if (navigation.isReady()) router.replace(href);
    else return navigation.addListener('ready', () => router.replace(href));
  }, [href]);
  return null;
}

const sectionNames: Record<string, string> = {
  '/': 'index', '/library/[id]': 'library/[id]',
};
export const Navigator = Object.assign(({ children }: { children: ReactNode }) => children, {
  useContext() {
    const route = useRoute();
    return useMemo(() => ({
      state: { index: 0, routes: [{ ...route, name: sectionNames[route.name] }] },
      descriptors: {},
    }), [route]);
  },
});
