import type { ReactNode } from 'react';

// Native screen surfaces on Vega cannot transition out of the shared Reanimated launch cover.
export function LaunchGate({ children }: { children: ReactNode }) {
  return children;
}
