// Settings (/settings), from the profile menu. The screen is the skin's, the same on every device;
// this route gives it the safe area, the page's colour and Back to wherever it was opened from.
import { HostContext } from '@vela/skin/src/host';
import { holdBack } from '@vela/skin/src/menu-key';
import { isTvFocus, offersTvKeyboardPreference, usesOwnTvKeyboard } from '@vela/skin/src/tv-focus';
import { useLook } from '@vela/skin/src/widgets/common/look';
import { SettingsScreen } from '@vela/skin/src/widgets/settings';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { useCallback, useState } from 'react';
import { SafeAreaView } from 'react-native-safe-area-context';
import { FocusBoundary } from '../src/focus-boundary';
import { useNativeDismissal } from '../src/native-dismissal';
import { backToOrigin } from '../src/router';
import { setTvKeyboardPreference } from '../src/data/platform';
import { useVela } from '../src/vela';
import { useSideClip } from '../src/side-clip-preference';
import { DEFAULT_SIDE_CLIP_LINK, SIDE_CLIP_DELAYS, SIDE_CLIP_QUALITIES, sideClipVideoId, type SideClipSettings } from '@vela/core';
import type { SettingsTextGroup } from '@vela/skin/src/widgets/settings';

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
  const [velaKeyboard, setVelaKeyboard] = useState(usesOwnTvKeyboard);
  const sideClip = useSideClip();
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: ui.page }}>
      <SettingsScreen active={active} onBack={leaveSettings} keyboard={offersTvKeyboardPreference() ? {
        enabled: velaKeyboard,
        setEnabled: enabled => {
          setTvKeyboardPreference(enabled);
          setVelaKeyboard(enabled);
        },
      } : undefined} textGroups={sideClip ? [sideClipGroup(...sideClip)] : undefined} />
    </SafeAreaView>
  );
}

const off = { value: 'off', label: 'Off' };

/** Settings → Brain rot mode: a muted, looping clip beside whatever plays, in a corner or a split. */
function sideClipGroup(settings: SideClipSettings, set: (next: SideClipSettings) => void): SettingsTextGroup {
  const rows: SettingsTextGroup['rows'] = [
    { id: 'side-clip-mode', name: 'Show', enabled: true, current: settings.mode,
      choices: [off, { value: 'corner', label: 'In a corner' }, { value: 'split', label: 'Split screen' }],
      pick: value => set({ ...settings, mode: value === 'corner' || value === 'split' ? value : 'off' }) },
  ];
  if (settings.mode === 'corner') rows.push(
    { id: 'side-clip-corner', name: 'Corner', enabled: true, current: settings.corner,
      choices: [{ value: 'top-left', label: 'Top left' }, { value: 'top-right', label: 'Top right' }, { value: 'bottom-left', label: 'Bottom left' }, { value: 'bottom-right', label: 'Bottom right' }],
      pick: value => set({ ...settings, corner: value as SideClipSettings['corner'] }) },
    { id: 'side-clip-size', name: 'Size', enabled: true, current: settings.size,
      choices: [{ value: 'small', label: 'Small' }, { value: 'medium', label: 'Medium' }, { value: 'large', label: 'Large' }],
      pick: value => set({ ...settings, size: value as SideClipSettings['size'] }) },
  );
  if (settings.mode === 'split') rows.push(
    { id: 'side-clip-side', name: 'Clip side', enabled: true, current: settings.side,
      choices: [{ value: 'left', label: 'Left' }, { value: 'right', label: 'Right' }, { value: 'top', label: 'Top' }, { value: 'bottom', label: 'Bottom' }],
      pick: value => set({ ...settings, side: value as SideClipSettings['side'] }) },
  );
  if (settings.mode !== 'off') rows.push(
    { id: 'side-clip-delay', name: 'Attention span', enabled: true, current: String(settings.delayMinutes),
      choices: SIDE_CLIP_DELAYS.map(value => ({ value: String(value), label: value === 0 ? 'None (right away)' : value === 60 ? '1 hour' : `${value} min` })),
      pick: value => set({ ...settings, delayMinutes: SIDE_CLIP_DELAYS.find(minutes => String(minutes) === value) ?? 0 }) },
    { id: 'side-clip-quality', name: 'Clip quality', enabled: true, current: settings.quality,
      choices: SIDE_CLIP_QUALITIES.map(value => ({ value, label: value === 'auto' ? 'Auto' : value === '2160' ? '4K' : `${value}p` })),
      pick: value => set({ ...settings, quality: value as SideClipSettings['quality'] }) },
  );
  const link = settings.link.trim();
  return {
    id: 'side-clip', title: 'Brain rot mode', rows,
    note: 'Plays muted and on repeat while you watch, for this profile only. Attention span is how many minutes you watch before it shows up. Your server downloads the clip once and keeps it, so YouTube is not asked every time. Clip quality applies to that saved copy and rounds down when YouTube lacks that height; the YouTube player picks its quality by itself. Hover the clip while it plays to change it there.',
    field: {
      label: 'YouTube link', value: settings.link, placeholder: DEFAULT_SIDE_CLIP_LINK,
      hint: 'Paste a YouTube link (youtube.com, youtu.be or Shorts). Tall and wide videos both fit. Empty uses Subway Surfers gameplay.',
      ...(link && !sideClipVideoId(link) ? { problem: "That isn't a YouTube link. Copy it from YouTube's Share button." } : {}),
      onChange: value => set({ ...settings, link: value }),
    },
  };
}
