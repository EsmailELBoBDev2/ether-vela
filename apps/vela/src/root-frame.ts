import { useSafeAreaFrame } from 'react-native-safe-area-context';

// On native the provider publishes its frame and insets in the same event.
export const useRootFrame = useSafeAreaFrame;
