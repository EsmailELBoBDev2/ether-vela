declare module 'expo-router/_ctx' {
  import type { ExpoRoot } from 'expo-router';
  import type { ComponentProps } from 'react';

  export const ctx: ComponentProps<typeof ExpoRoot>['context'];
}
