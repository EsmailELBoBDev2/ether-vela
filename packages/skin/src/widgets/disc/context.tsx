// Context and skin widget binding for DiscScene (`{ type: 'widget', widget: 'discScene' }`).
import { createContext, useContext, type ReactNode, type Ref } from 'react';
import type { WidgetProps } from '../../host';
import { DiscScene, type DiscSceneHandle, type DiscSceneProps } from './scene';

export interface DiscSceneContextValue extends DiscSceneProps {
  sceneRef?: Ref<DiscSceneHandle>;
}

export const DiscSceneContext = createContext<DiscSceneContextValue | null>(null);

export function DiscSceneProvider({
  value,
  children,
}: {
  value: DiscSceneContextValue | null;
  children: ReactNode;
}) {
  return <DiscSceneContext.Provider value={value}>{children}</DiscSceneContext.Provider>;
}

export function useDiscSceneContext(): DiscSceneContextValue | null {
  return useContext(DiscSceneContext);
}

/** Skin widget entry registered as `discScene` in WIDGETS. Draws nothing outside DiscSceneProvider. */
export function DiscSceneWidget(_props: WidgetProps) {
  const value = useDiscSceneContext();
  if (!value) return null;
  const { sceneRef, ...props } = value;
  return <DiscScene ref={sceneRef} {...props} />;
}
