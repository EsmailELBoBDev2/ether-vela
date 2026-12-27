import type { Env } from './vocabulary';

export function routeLoading({ route, homeSlow }: Pick<Env, 'route' | 'homeSlow'>) {
  const home = route === 'home';
  return {
    holdCover: route === 'library' || home,
    showSlowHome: home && homeSlow,
  };
}

/** Home or a library whose content nobody can see yet: the opening ident covers that moment. A library
 * that is still being read is not one, its page and navigation can be used meanwhile. */
export function pageUndrawn({ route, load, homeSlow }: Pick<Env, 'route' | 'load' | 'homeSlow'>, covered: boolean): boolean {
  if (route !== 'home' && route !== 'library') return false;
  if (load === 'loading') return route === 'home' && !homeSlow;
  return load === 'ready' && covered;
}
