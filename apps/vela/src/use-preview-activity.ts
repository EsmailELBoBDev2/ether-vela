import { useEffect, useState } from 'react';
import { AppState, Platform } from 'react-native';
import { watchViewerVisibility } from './data/viewer-visibility';
import { watchPreviewActivity } from './preview-activity';

export function usePreviewActivity(): boolean {
  const [recent, setRecent] = useState(false);
  const [away, setAway] = useState(true);
  const [blurred, setBlurred] = useState(false);
  useEffect(() => watchPreviewActivity(setRecent), []);
  useEffect(() => watchViewerVisibility(setAway), []);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const blur = AppState.addEventListener('blur', () => setBlurred(true));
    const focus = AppState.addEventListener('focus', () => setBlurred(false));
    return () => { blur.remove(); focus.remove(); };
  }, []);
  return recent && !away && !blurred;
}
