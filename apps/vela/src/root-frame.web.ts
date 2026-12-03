import { useWindowDimensions } from 'react-native';

// The web safe-area provider element can be content-sized. The app fills the browser window.
export const useRootFrame = useWindowDimensions;
