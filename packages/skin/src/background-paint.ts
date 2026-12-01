import type { ReactNode } from 'react';

/** Hosts that paint gradients as view layers provide this at bundle time. */
export function paintBackground(_backgroundImage: unknown): ReactNode {
  return null;
}
