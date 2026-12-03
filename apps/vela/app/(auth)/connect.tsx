// Connect a server (/connect), opened from the profile menu: add a Jellyfin, Emby or Plex
// server, or switch to one of yours (or, with ?plex=1, link Plex again). A switch, or a sign-in to the server just added, goes home,
// where a server that still needs a sign-in shows its signed-out page.
import { useVela as useSession, useVelaState } from '@vela/core/react';
import { Connect } from '@vela/skin/src/widgets/auth';
import { HostContext } from '@vela/skin/src/host';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import { router } from '../../src/router';
import { useCallback, useRef } from 'react';
import { View } from 'react-native';
import { useVela } from '../../src/vela';
import { backFromNavigation } from '@vela/skin/src/menu-key';
import { systemTvFocus } from '@vela/skin/src/tv-focus';

export default function ConnectServer() {
  const session = useSession();
  // ?plex=1 opens straight on Sign in with Plex (linked again from Switch profile).
  const { plex } = useLocalSearchParams<{ plex?: string }>();
  const servers = useVelaState(s => s.servers);
  const auth = useVelaState(s => s.auth);
  const plexHome = auth.plex?.state === 'profiles' || servers.plex?.state === 'profiles';
  usePreventRemove(systemTvFocus() && plexHome, backFromNavigation);
  const openedOn = useRef(auth.serverId);
  const leave = useCallback(() => {
    const current = session.getState().auth.serverId;
    if (openedOn.current && current && openedOn.current !== current) router.dismissTo('/');
    else if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [session]);
  const app = useVela();
  const host = app.host('auth', 'connect');
  if (!host) return <View style={{ flex: 1 }} />;
  return (
    <HostContext.Provider value={host}>
      <Connect servers={servers} actions={session.servers} auth={auth} authActions={session.auth} branding={app.authArt} onClose={leave}
        plexLink={plex === '1'} />
    </HostContext.Provider>
  );
}
