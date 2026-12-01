import { createNavigatorFactory, StackActions, StackRouter, useNavigationBuilder } from '@react-navigation/native';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, BackHandler, StyleSheet, Text, View } from 'react-native';
import { createExitConfirm, EXIT_CONFIRM_WINDOW_MS } from '../../vela/src/exit-confirm';
import { routeVisibility } from './route-path';

const ROOT_EXIT_ROUTES = new Set(['/', '/sign-in']);
const SECTION_ROUTES = new Set(['/library/[id]', '/live', '/screen/[id]']);

export { routeVisibility };

function VegaStack({ children, initialRouteName }: { children: ReactNode; initialRouteName: string }) {
  const { state, descriptors, navigation, NavigationContent } = useNavigationBuilder(StackRouter, { children, initialRouteName });
  const latest = useRef({ state, navigation });
  latest.current = { state, navigation };
  const exitConfirm = useRef(createExitConfirm(EXIT_CONFIRM_WINDOW_MS)).current;
  const [confirmVisible, setConfirmVisible] = useState(false);
  const confirmTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const clearConfirm = () => {
    clearTimeout(confirmTimer.current);
    confirmTimer.current = undefined;
    exitConfirm.reset();
    setConfirmVisible(false);
  };

  useEffect(() => {
    clearConfirm();
  }, [state.index, state.routes[state.index]?.key]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', next => {
      if (next !== 'active') clearConfirm();
    });
    return () => {
      subscription.remove();
      clearTimeout(confirmTimer.current);
    };
  }, []);

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      const { state: current, navigation: nav } = latest.current;
      if (current.index > 0) {
        clearConfirm();
        nav.dispatch(StackActions.pop());
        return true;
      }
      const routeName = current.routes[current.index]?.name ?? '';
      if (SECTION_ROUTES.has(routeName)) {
        clearConfirm();
        nav.dispatch(StackActions.replace('/'));
        return true;
      }
      if (ROOT_EXIT_ROUTES.has(routeName)) {
        const outcome = exitConfirm.press(Date.now());
        if (outcome === 'exit') {
          clearConfirm();
          BackHandler.exitApp();
          return true;
        }
        setConfirmVisible(true);
        clearTimeout(confirmTimer.current);
        confirmTimer.current = setTimeout(() => {
          exitConfirm.reset();
          setConfirmVisible(false);
        }, EXIT_CONFIRM_WINDOW_MS);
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
        {confirmVisible ? (
          <View pointerEvents="none" style={styles.confirmWrap}>
            <View style={styles.confirmPill}>
              <Text style={styles.confirmText}>Press Back again to exit</Text>
            </View>
          </View>
        ) : null}
      </View>
    </NavigationContent>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#090b0e' },
  screen: StyleSheet.absoluteFillObject,
  hidden: { display: 'none' },
  confirmWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 48,
    alignItems: 'center',
  },
  confirmPill: {
    backgroundColor: 'rgba(18, 21, 27, 0.94)',
    borderColor: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  confirmText: {
    color: '#f5f1e9',
    fontSize: 18,
    fontWeight: '600',
  },
});

export const createVegaStack = createNavigatorFactory(VegaStack);
