import { createContext, type ReactNode } from 'react';
import { useWindowDimensions } from 'react-native';

export const LargeProfileMenuText = createContext(false);

export function ProfileMenuTextLayout({ children }: { children: ReactNode }) {
  const { fontScale } = useWindowDimensions();
  return <LargeProfileMenuText.Provider value={fontScale >= 1.5}>{children}</LargeProfileMenuText.Provider>;
}
