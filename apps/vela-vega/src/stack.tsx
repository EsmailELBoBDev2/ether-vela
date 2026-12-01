import { createNavigatorFactory, StackActions, StackRouter, useNavigationBuilder } from '@react-navigation/native';
import { useEffect, useRef, type ReactNode } from 'react';
import { BackHandler, StyleSheet, View } from 'react-native';
import { routeVisibility } from './route-path';

const ROOT_EXIT_ROUTES = new Set(['/', '/sign-in']);
const SECTION_ROUTES = new Set(['/library/[id]', '/live', '/screen/[id]']);

export { routeVisibility };

function VegaStack({ children, initialRouteName }: { children: ReactNode; initialRouteName: string }) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder(StackRouter, { children, initialRouteName });
  const latest = useRef({ state, navigation });
  latest.current = { state, navigation };

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const { state: current, navigation: nav } = latest.current;
      if (current.index > 0) {
        nav.dispatch(StackActions.pop());
        return true;
      }
      const routeName = current.routes[current.index]?.name ?? '';
      if (SECTION_ROUTES.has(routeName)) {
        nav.dispatch(StackActions.replace('/'));
        return true;
      }
      if (ROOT_EXIT_ROUTES.has(routeName)) {
        // Exit at the root; the shared #96 exit confirmation dialog (fix/exit-confirm) hooks
        // ahead of this via BackHandler / holdBack once merged.
        BackHandler.exitApp();
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, []);

  return (
    <NavigationContent>
      <View style={styles.root}>
        {state.routes.map((route, index) => {
          const visibility = routeVisibility(state.routes, state.index, index);
          return (
            <View
              key={route.key}
              pointerEvents={visibility === 'active' ? 'auto' : 'none'}
              importantForAccessibility={visibility === 'active' ? 'auto' : 'no-hide-descendants'}
              style={visibility === 'hidden' ? styles.hidden : styles.screen}
            >
              {descriptors[route.key].render()}
            </View>
          );
        })}
      </View>
    </NavigationContent>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#090b0e' },
  screen: StyleSheet.absoluteFillObject,
  hidden: { display: 'none' },
});

export const createVegaStack = createNavigatorFactory(VegaStack);
