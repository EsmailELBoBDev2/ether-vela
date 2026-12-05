import type { Env } from './vocabulary';

export function routeLoading({ route, load, homeSlow }: Pick<Env, 'route' | 'load' | 'homeSlow'>, hasSearch: boolean) {
  const home = route === 'home';
  const searching = home && hasSearch;
  return {
    holdCover: route === 'library' || (home && !searching),
    showRoute: !searching || load === 'ready',
    showSlowHome: home && !searching && homeSlow,
  };
}
