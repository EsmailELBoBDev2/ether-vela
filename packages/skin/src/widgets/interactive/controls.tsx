import { ScrollView, StyleSheet, Text, TVFocusGuideView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FocusPressable } from '../../focus';
import { HostContext, useHost, type SkinHost } from '../../host';
import { cardMenuBackground } from '../../resolve/ui';
import { useInteraction } from '../common/controls';
import { useFocusClaim } from '../common/focus-claim';
import { useLook } from '../common/look';
import { CompanionPairingCode } from './pairing-code';

interface Action {
  label: string;
  disabled?: boolean;
  onPress(): void;
}

interface Row extends Action { id: string }
interface Companion {
  slot: number;
  status: string;
  url?: string;
  action: Action;
}

interface Props {
  host: SkinHost;
  trigger: Action;
  retry?: Action;
  open: boolean;
  status?: string;
  actions: readonly Row[];
  companions: readonly Companion[];
  keyboard?: readonly { key: string; label: string }[];
  quit?: Action;
}

/** Controls for a plugin-served surface. The host supplies actions and pairing status. */
export function InteractiveAppControls({ host, ...props }: Props) {
  return <HostContext.Provider value={host}><Controls {...props} /></HostContext.Provider>;
}

function Controls({ trigger, retry, open, status, actions, companions, keyboard, quit }: Omit<Props, 'host'>) {
  const host = useHost();
  const { ui, text } = useLook();
  const insets = useSafeAreaInsets();
  const pairing = companions.find(item => item.url);
  const widePairing = !!pairing && host.viewport.width >= 720;
  const nav = <ScrollView style={styles.scroll} contentContainerStyle={styles.rows}>
    {status ? <Text accessibilityLiveRegion="polite" style={text({ 'font-size': '14px' })} testID="interactive-status">{status}</Text> : null}
    {actions.map(({ id, ...action }, index) => <Button key={id} {...action} preferred={index === 0} />)}
    {keyboard?.length ? <View style={[styles.companion, { borderColor: ui.glassEdge }]} testID="interactive-keyboard">
      {keyboard.map(({ key, label }, index) => <Text key={index} style={text({ color: '$ui.inkSecondary', 'font-size': '14px' })}>{key} · {label}</Text>)}
    </View> : null}
    {companions.map(({ slot, status, action, url }) => <View key={slot} style={[styles.companion, { borderColor: ui.glassEdge }]}>
      <Text style={text({ color: '$ui.inkSecondary', 'font-size': '14px' })}>{status}</Text>
      <Button {...action} />
      {url && !widePairing && <CompanionPairingCode url={url} />}
    </View>)}
    {quit && <Button {...quit} />}
    {open && <Button label="Close menu" onPress={trigger.onPress} />}
  </ScrollView>;
  const surface = { backgroundColor: cardMenuBackground(ui), borderColor: ui.glassEdgeStrong, borderRadius: ui.radiusPanel };

  return <View pointerEvents="box-none" style={StyleSheet.absoluteFill}>
    <View style={[styles.toolbar, { top: insets.top + 12, right: insets.right + 12 }]}>
      <Button {...trigger} preferred={!open} canFocus={!open} />
      {retry && <Button {...retry} />}
    </View>
    {(open || status) ? <View pointerEvents="box-none" style={[styles.center, {
      paddingTop: insets.top + ui.controlHeight + 24, paddingBottom: insets.bottom + 12,
      paddingLeft: insets.left + 12, paddingRight: insets.right + 12,
    }]}>
      <View style={[styles.panel, surface]} testID={open ? 'interactive-menu' : undefined}>
        {open && host.env.tv
          ? <TVFocusGuideView style={styles.scroll} autoFocus trapFocusUp trapFocusDown trapFocusLeft trapFocusRight>{nav}</TVFocusGuideView>
          : nav}
      </View>
      {widePairing && pairing?.url && <View style={[styles.pairing, surface]}><CompanionPairingCode url={pairing.url} /></View>}
    </View> : null}
  </View>;
}

function Button({ label, disabled, onPress, preferred, canFocus = true }: Action & { preferred?: boolean; canFocus?: boolean }) {
  const { env } = useHost();
  const { ui, text } = useLook();
  const { state, handlers } = useInteraction();
  const claim = useFocusClaim(preferred);
  return <FocusPressable {...handlers} onPress={disabled ? undefined : onPress} accessibilityRole="button"
    accessibilityState={{ disabled }} focusable={canFocus} disabled={disabled && !env.tv} hasTVPreferredFocus={claim}
    style={[styles.button, {
      minHeight: ui.controlHeight,
      borderRadius: Math.min(ui.radiusControl, ui.radiusCard),
      backgroundColor: state.pressed || state.hover ? ui.controlHover : ui.control,
      borderColor: state.focus ? ui.accent : 'transparent',
      opacity: disabled ? 0.5 : 1,
    }]}>
    <Text style={text({ 'font-size': `${ui.controlFontSize}px` })}>{label}</Text>
  </FocusPressable>;
}

const styles = StyleSheet.create({
  toolbar: { position: 'absolute', flexDirection: 'row', gap: 8, zIndex: 1 },
  center: { flex: 1, flexDirection: 'row', gap: 16, alignItems: 'center', justifyContent: 'center' },
  panel: { width: 340, maxWidth: '100%', maxHeight: '100%', borderWidth: 1, overflow: 'hidden' },
  pairing: { width: 320, maxHeight: '100%', borderWidth: 1, padding: 16 },
  scroll: { flexShrink: 1, minHeight: 0 },
  rows: { padding: 16, gap: 8 },
  companion: { paddingVertical: 8, gap: 8, borderTopWidth: 1 },
  button: { justifyContent: 'center', paddingHorizontal: 14, paddingVertical: 6, borderWidth: 2 },
});
