import { useEffect, useState } from 'react';
import { focusElement } from '@vela/skin/src/escape';
import { receivesRemoteSearch } from '@vela/skin/src/tv-focus';
import { pressed, useRemote } from '@vela/skin/src/widgets/player/remote';
import { router } from './router';
import { allowsTvRemoteSearch } from './tv-remote-search-policy';

export function useTvRemoteSearch(pathname: string, signedIn: boolean, closeOverlays: () => void): void {
  const [request, setRequest] = useState(0);
  useRemote(event => {
    if (!signedIn || !receivesRemoteSearch() || event.eventType !== 'search' || !pressed(event)) return;
    if (!allowsTvRemoteSearch(pathname)) return;
    closeOverlays();
    setRequest(value => value + 1);
    if (pathname !== '/search') router.navigate('/search');
  });
  useEffect(() => {
    if (request === 0 || !signedIn) return;
    // Search registers its editor after the route transition and the skin commit.
    const timer = setInterval(() => {
      if (pathname === '/search' && focusElement('vela-search-editor', true)) setRequest(0);
    }, 50);
    const timeout = setTimeout(() => setRequest(0), 2000);
    return () => { clearInterval(timer); clearTimeout(timeout); };
  }, [pathname, request, signedIn]);
}
