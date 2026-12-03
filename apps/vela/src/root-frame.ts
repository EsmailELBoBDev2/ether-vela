import { useSafeAreaFrame } from 'react-native-safe-area-context';

// On native the provider publishes its frame and insets in the same event.
export const useRootFrame = useSafeAreaFrame;

/** The provider already batches the native frame and insets in its event. */
export function useCommittedFrame<T>(sample: T): T {
  return sample;
}
