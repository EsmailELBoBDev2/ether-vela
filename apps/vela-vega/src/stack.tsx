import { createNavigatorFactory, StackRouter, useNavigationBuilder } from '@react-navigation/native';
import { StyleSheet, View } from 'react-native';
import type { ReactNode } from 'react';

function VegaStack({ children, initialRouteName }: { children: ReactNode; initialRouteName: string }) {
  const { state, descriptors, NavigationContent } = useNavigationBuilder(StackRouter, { children, initialRouteName });
  return (
    <NavigationContent>
      <View style={styles.root}>
        {state.routes.map((route, index) => (
          <View key={route.key} style={index === state.index ? styles.screen : styles.hidden}>
            {descriptors[route.key].render()}
          </View>
        ))}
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
