import type { Env } from './vocabulary';

export function routeLoading({ route, homeSlow }: Pick<Env, 'route' | 'homeSlow'>) {
  const home = route === 'home';
  return {
    holdCover: route === 'library' || home,
    showSlowHome: home && homeSlow,
  };
}
