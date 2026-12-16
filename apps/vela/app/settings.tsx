// Settings (/settings), from the profile menu. The screen is the skin's, the same on every device;
// this route gives it the safe area, the page's colour and Back to wherever it was opened from.
import { HostContext, useHost } from '@vela/skin/src/host';
import { holdBack } from '@vela/skin/src/menu-key';
import { isTvFocus, isTvFormFactor, offersTvKeyboardPreference, usesOwnTvKeyboard } from '@vela/skin/src/tv-focus';
import { useLook } from '@vela/skin/src/widgets/common/look';
import { SettingsScreen } from '@vela/skin/src/widgets/settings';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useState } from 'react';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusBoundary } from '../src/focus-boundary';
import { useNativeDismissal } from '../src/native-dismissal';
import { useVideoUpscalingPreference } from '../src/video-upscaling-preference';
import { useDisplayMatchingPreferences } from '../src/display-matching-preferences';
import { backToOrigin } from '../src/router';
import { setTvKeyboardPreference } from '../src/data/platform';
import { VIEWER_AWAY_HOURS, viewerAwayLabel, viewerOnOpenLabel } from '../src/viewer-prompt-settings';
import { useVela } from '../src/vela';
import { televisionTopClearance } from '../src/window-clearance';

const leaveSettings = () => backToOrigin();

export default function Settings() {
  const { host } = useVela();
  const skin = host('home', '');
  const active = useIsFocused();
  useFocusEffect(useCallback(() => {
    if (!isTvFocus()) return;
    return holdBack(() => { leaveSettings(); return true; }, { route: true });
  }, []));
  // tvOS can close the contained modal on Menu without the navigator hearing of it.
  useNativeDismissal();
  return skin ? (
    <FocusBoundary active={active} enterWhenReady trap style={{ flex: 1 }}>
      <HostContext.Provider value={skin}><SettingsPage active={active} /></HostContext.Provider>
    </FocusBoundary>
  ) : null;
}

function SettingsPage({ active }: { active: boolean }) {
  const { ui } = useLook();
  const { viewport } = useHost();
  const safeArea = useSafeAreaInsets();
  const tv = isTvFormFactor();
  const tvPadding = tv ? {
    paddingTop: televisionTopClearance(safeArea.top, viewport.height),
    paddingBottom: televisionTopClearance(safeArea.bottom, viewport.height),
  } : undefined;
  const { launchSettings, viewerPrompt: [prompt, setPrompt] } = useVela();
  const [velaKeyboard, setVelaKeyboard] = useState(usesOwnTvKeyboard);
  const displayMatching = useDisplayMatchingPreferences(active);
  const upscaling = useVideoUpscalingPreference(active);
  return (
    <SafeAreaView edges={tv ? ['left', 'right'] : undefined} style={[{ flex: 1, backgroundColor: ui.page }, tvPadding]}>
      <SettingsScreen active={active} onBack={leaveSettings} launch={launchSettings} startupRows={[
        { id: 'viewer-ask-on-open', name: viewerOnOpenLabel, enabled: true, current: prompt.onOpen ? 'on' : 'off',
          choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On' }],
          pick: value => setPrompt({ ...prompt, onOpen: value === 'on' }) },
        { id: 'viewer-away', name: 'Ask after time away', enabled: true, current: String(prompt.awayHours),
          choices: VIEWER_AWAY_HOURS.map(hours => ({ value: String(hours), label: viewerAwayLabel(hours) })),
          pick: value => { const hours = VIEWER_AWAY_HOURS.find(hours => String(hours) === value); if (hours !== undefined) setPrompt({ ...prompt, awayHours: hours }); } },
      ]} displayMatching={displayMatching} upscaling={upscaling} keyboard={offersTvKeyboardPreference() ? {
        enabled: velaKeyboard,
        setEnabled: enabled => {
          setTvKeyboardPreference(enabled);
          setVelaKeyboard(enabled);
        },
      } : undefined} />
    </SafeAreaView>
  );
}
