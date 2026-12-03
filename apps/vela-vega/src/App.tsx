import { NavigationContainer, DarkTheme } from '@react-navigation/native';
import { createVegaStack } from './stack';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { preloadVelaHome, VelaProvider } from '../../vela/src/vela';
import { SurfaceProvider, SurfaceToasts } from '../../vela/src/surfaces';
import { appRenderTier } from '../../vela/src/render-tier';
import SignIn from '../../vela/app/(auth)/sign-in';
import Connect from '../../vela/app/(auth)/connect';
import Sections from '../../vela/app/(sections)/_layout';
import { config } from './config';
import { reportMediaProbe } from './media-probe';
import { loadPreferences, loadSecrets } from './storage';
import { navigation } from './router';

const Stack = createVegaStack();
appRenderTier();

export function App() {
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  useEffect(() => {
    if (config.probeMedia) void reportMediaProbe().catch(() => console.info('Vela Vega media probe unavailable'));
    void Promise.all([loadPreferences(config.skin), loadSecrets()])
      .then(() => {
        preloadVelaHome();
        setState('ready');
      }, () => setState('error'));
  }, []);
  if (state !== 'ready') return <View style={{ flex: 1, backgroundColor: '#111' }}>
    {state === 'error' && <Text style={{ color: '#fff' }}>Vela could not read device storage.</Text>}
  </View>;
  return (
    <SafeAreaProvider>
      <NavigationContainer ref={navigation} theme={DarkTheme}>
        <VelaProvider>
          <SurfaceProvider>
            {/* Defer feature modules until the stack first opens their screens. */}
            <Stack.Navigator initialRouteName="/sign-in">
              <Stack.Screen name="/sign-in" component={SignIn} initialParams={{ returnTo: config.returnTo }} />
              <Stack.Screen name="/connect" component={Connect} />
              <Stack.Screen name="/" component={Sections} />
              <Stack.Screen name="/calendar" component={Sections} />
              <Stack.Screen name="/live" component={Sections} />
              <Stack.Screen name="/library/[id]" component={Sections} />
              <Stack.Screen name="/screen/[id]" component={Sections} />
              <Stack.Screen name="/title/[id]" getComponent={() => require('../../vela/app/title/[id]').default} />
              <Stack.Screen name="/disc/[id]" getComponent={() => require('../../vela/app/disc/[id]').default} />
              <Stack.Screen name="/watch/[id]" getComponent={() => require('../../vela/app/watch/[id]').default} />
              <Stack.Screen name="/search" getComponent={() => require('../../vela/app/search').default} />
              <Stack.Screen name="/row/[id]" getComponent={() => require('../../vela/app/row/[id]').default} />
              <Stack.Screen name="/person" getComponent={() => require('../../vela/app/person').default} />
              <Stack.Screen name="/collection/[id]" getComponent={() => require('../../vela/app/collection/[id]').default} />
              <Stack.Screen name="/screen/[id]/[page]" getComponent={() => require('../../vela/app/screen/[id]/[page]').default} />
              <Stack.Screen name="/game/[id]" getComponent={() => require('../../vela/app/game/[id]').default} />
              <Stack.Screen name="/playlists" getComponent={() => require('../../vela/app/playlists').default} />
              <Stack.Screen name="/libraries" getComponent={() => require('../../vela/app/libraries').default} />
              <Stack.Screen name="/multiview" getComponent={() => require('../../vela/app/multiview').default} />
            </Stack.Navigator>
            <SurfaceToasts />
          </SurfaceProvider>
        </VelaProvider>
      </NavigationContainer>
    </SafeAreaProvider>
  );
}
