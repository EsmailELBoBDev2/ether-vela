// Manage libraries, from the profile menu: the viewer's order for the libraries in the navigation,
// and which ones it shows, kept on this device for this server and viewer (core
// store/library-orders.ts). Up and Down move a library one place, so a remote works as well as
// touch. Hiding Live TV also removes its content from Home.
import { useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import { ActivityIndicator, Platform, ScrollView, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useFocusEffect, useIsFocused } from 'expo-router';
import { holdBack } from '@vela/skin/src/menu-key';
import { isTvFocus } from '@vela/skin/src/tv-focus';
import { FocusBoundary } from '../focus-boundary';
import { useNativeDismissal } from '../native-dismissal';
import { backToOrigin } from '../router';
import { moveLibraryFocus } from './library-focus';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { libraryQualifiers, manageableLibraries, msg, orderLibraries, viewerLibraryOrder } from '@vela/core';
import { useVelaState } from '@vela/core/react';
import { FocusPressable as Pressable } from '@vela/skin/src/focus';
import { useFocusClaim } from '@vela/skin/src/widgets/common/focus-claim';
import { useSheetStyles } from '@vela/skin/src/sheet-styles';
import { useVela } from '../vela';

// The layout pads only Android's system bars (app/_layout.tsx), so on iOS and the web the screen
// keeps clear of the status bar and the home indicator itself, as Downloads does; a TV has none.
const BARS: Edge[] = Platform.isTV || Platform.OS === 'android' ? [] : ['top', 'bottom'];

export function LibrariesScreen() {
  const styles = useSheetStyles(libraryStyles);
  const { store } = useVela();
  const active = useIsFocused();
  useNativeDismissal();
  useFocusEffect(useCallback(() => {
    if (!isTvFocus()) return;
    return holdBack(() => { backToOrigin(); return true; }, { route: true });
  }, []));
  const list = useVelaState(state => state.libraries);
  const home = useVelaState(state => state.home);
  const libraries = useMemo(() => list.value ? manageableLibraries({ home, libraries: list }) : [], [home, list]);
  const preference = useVelaState(viewerLibraryOrder);
  const rows = useMemo(() => orderLibraries(libraries, preference), [libraries, preference]);
  const entered = useRef(false);
  const [confirming, setConfirming] = useState(false);
  // The control that takes focus after the list changes under it: `<library id>:up`, `:down`, 'reset'.
  const [refocus, setRefocus] = useState('');
  const claimed = useCallback(() => setRefocus(''), []);
  // From the server's list, so a library keeps its number when the viewer moves it.
  const qualifiers = useMemo(() => libraryQualifiers(libraries), [libraries]);
  const move = (id: string, step: -1 | 1) => {
    const to = rows.findIndex(row => row.library.id === id) + step;
    if (step < 0) store.libraryOrders.moveUp(id); else store.libraryOrders.moveDown(id);
    // Focus stays on the button pressed, or moves to the other one once the library reaches an end.
    const end = step < 0 ? to === 0 : to === rows.length - 1;
    setRefocus(`${id}:${(step < 0) !== end ? 'up' : 'down'}`);
  };
  const reset = () => { store.libraryOrders.reset(); setConfirming(false); setRefocus('reset'); };
  return <FocusBoundary active={active} trap style={{ flex: 1 }} testID="library-manager">
    <SafeAreaView edges={BARS} style={styles.page}>
      <View style={styles.top} testID="library-focus-top"><Control column={0} label={msg('ui.back')} preferred={active && !refocus && !confirming && !entered.current} onFocus={() => { entered.current = true; }} onPress={backToOrigin} style={styles.round}><Text style={styles.roundText}>‹</Text></Control>
        <View style={{ flex: 1 }}><Text style={styles.eyebrow}>{msg('libraries.onDevice')}</Text><Text accessibilityRole="header" style={styles.title}>{msg('ui.manageLibraries')}</Text></View>
      </View>
      <Text style={styles.hint}>{msg('libraries.hint')}</Text>
      {list.load === 'failed' && !list.value ? <View style={styles.failed}>
        <Text accessibilityRole="alert" style={styles.error}>{msg('libraries.loadFailed')}</Text>
        <Control label={msg('media.ui.retry')} onPress={() => void store.home.libraries()} style={[styles.button, styles.retry]}><Text style={styles.buttonText}>{msg('media.ui.retry')}</Text></Control>
      </View>
        : !list.value ? <ActivityIndicator color="#d5a676" size="large" />
        : !libraries.length ? <Text style={styles.empty}>{msg('libraries.empty')}</Text> : null}
      <ScrollView style={styles.list} contentContainerStyle={styles.rows}>
        {rows.map(({ library, hidden }, index) => {
          // Libraries with one name differ by their kind, and by their place in the server's list when
          // the kind is the same too ("movies · 2"), on screen and in the button labels.
          const qualifier = qualifiers.get(library.id);
          const detail = [qualifier?.kind, qualifier?.position, hidden ? msg('libraries.hidden') : ''].filter(Boolean).join(' · ');
          const named = qualifier ? `${library.name}, ${[qualifier.kind, qualifier.position].filter(Boolean).join(' ')}` : library.name;
          return <View key={library.id} testID={`library-row-${library.id}`} style={styles.row}>
            <View style={styles.controls}>
              <Control column={0} label={msg(hidden ? 'libraries.showNamed' : 'libraries.hideNamed', { library: named })}
                onPress={() => store.libraryOrders.setHidden(library.id, !hidden)}
                style={[styles.button, styles.toggle, !hidden && styles.quiet]}>
                <Text style={styles.buttonText}>{msg(hidden ? 'libraries.show' : 'libraries.hide')}</Text>
              </Control>
              <Control column={1} label={msg('libraries.moveNamedUp', { library: named })} disabled={index === 0}
                preferred={refocus === `${library.id}:up`} onClaimed={claimed}
                onPress={() => move(library.id, -1)} style={[styles.round, styles.step]}><Text style={styles.arrow}>↑</Text></Control>
              <Control column={2} label={msg('libraries.moveNamedDown', { library: named })} disabled={index === rows.length - 1}
                preferred={refocus === `${library.id}:down`} onClaimed={claimed}
                onPress={() => move(library.id, 1)} style={[styles.round, styles.step]}><Text style={styles.arrow}>↓</Text></Control>
            </View>
            <View style={styles.name}>
              <Text style={[styles.nameText, hidden && styles.hidden]}>{library.name}</Text>
              {detail ? <Text style={styles.detail}>{detail}</Text> : null}
            </View>
          </View>;
        })}
        {rows.length > 0 && <View testID="library-focus-bottom">
          {confirming ? <View style={styles.confirm}>
            <View style={styles.controls}>
              <Control column={0} label={msg('ui.cancel')} preferred onPress={() => { setConfirming(false); setRefocus('reset'); }}
                style={[styles.button, styles.quiet]}><Text style={styles.buttonText}>{msg('ui.cancel')}</Text></Control>
              <Control column={1} label={msg('libraries.reset')} onPress={reset}
                style={styles.button}><Text style={styles.buttonText}>{msg('libraries.reset')}</Text></Control>
            </View>
            <Text style={styles.confirmText}>{msg('libraries.resetPrompt')}</Text>
          </View> : <Control column={0} label={msg('libraries.reset')} preferred={refocus === 'reset'} onClaimed={claimed}
            onPress={() => setConfirming(true)} style={[styles.button, styles.quiet, styles.reset]}>
            <Text style={styles.buttonText}>{msg('libraries.reset')}</Text>
          </Control>}
        </View>}
      </ScrollView>
    </SafeAreaView>
  </FocusBoundary>;
}

/** A button that shows a TV's or keyboard's focus natively (on the web FocusPressable's ring
 * shows it). Once `preferred`, it takes focus (the TV's focus engine, the web's) and says so. */
function Control({ label, column, disabled, preferred, onClaimed, onFocus, onPress, style, children }: {
  label: string;
  column?: number;
  onFocus?(): void;
  disabled?: boolean;
  preferred?: boolean;
  onClaimed?(): void;
  onPress(): void;
  style: StyleProp<ViewStyle>;
  children: ReactNode;
}) {
  const styles = useSheetStyles(controlStyles);
  const claim = useFocusClaim(preferred && !disabled);
  const [focused, setFocused] = useState(false);
  const button = useRef<ComponentRef<typeof Pressable>>(null);
  useEffect(() => {
    if (disabled) setFocused(false);
  }, [disabled]);
  useEffect(() => {
    if (!preferred || disabled) return;
    if (Platform.OS === 'web') {
      button.current?.focus();
      onClaimed?.();
    }
  }, [preferred, disabled, onClaimed]);
  useEffect(() => {
    if (!claim || !onClaimed) return;
    const frame = requestAnimationFrame(onClaimed);
    return () => cancelAnimationFrame(frame);
  }, [claim, onClaimed]);
  return <Pressable ref={button} accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled}
    {...(Platform.OS === 'web' && column !== undefined ? { dataSet: { libraryColumn: String(column) }, onKeyDown: moveLibraryFocus } : {})}
    focusable={!disabled} hasTVPreferredFocus={claim} onPress={onPress} onFocus={() => {
      setFocused(true);
      onFocus?.();
      if (preferred) onClaimed?.();
    }} onBlur={() => setFocused(false)}
    style={[styles.control, style, disabled && styles.disabled, focused && Platform.OS !== 'web' && styles.focused]}>{children}</Pressable>;
}

const libraryStyles = StyleSheet.create({ page: { flex: 1, backgroundColor: '#0d0f13', paddingHorizontal: 30, paddingTop: 30 }, top: { paddingLeft: 10, flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 12 }, eyebrow: { color: '#b9865f', fontSize: 10, fontWeight: '800', letterSpacing: 2 }, title: { color: '#f5f0e8', fontSize: 34, fontWeight: '700' },
  hint: { fontSize: 14, color: '#aeb3bd', marginBottom: 20, maxWidth: 780 }, list: { flex: 1 }, rows: { gap: 10, paddingBottom: 40, maxWidth: 780 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, backgroundColor: '#22262d', borderRadius: 12, padding: 10 }, name: { flexGrow: 1, flexBasis: 100, minWidth: 0 }, nameText: { color: '#fff', fontSize: 17, fontWeight: '700' }, hidden: { color: '#878d98' }, detail: { fontSize: 14, color: '#aeb3bd', marginTop: 3 },
  controls: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 46, height: 46, borderRadius: 23, backgroundColor: '#242830', alignItems: 'center', justifyContent: 'center' }, roundText: { color: '#fff', fontSize: 36, lineHeight: 38 }, step: { backgroundColor: '#353a44' }, arrow: { color: '#fff', fontSize: 19 },
  button: { alignSelf: 'center', minHeight: 44, backgroundColor: '#915b3b', borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 18 }, buttonText: { fontSize: 14, color: '#fff', fontWeight: '700' }, toggle: { minWidth: 88 }, quiet: { backgroundColor: '#3b404a' }, reset: { alignSelf: 'flex-start', marginTop: 10, marginLeft: 10 },
  failed: { alignItems: 'flex-start', gap: 12 }, error: { fontSize: 14, color: '#ffd0c9', backgroundColor: '#512a2a', padding: 10, borderRadius: 10 }, retry: { alignSelf: 'flex-start' }, empty: { color: '#aeb3bd', fontSize: 17, marginTop: 30 },
  confirm: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 10, backgroundColor: '#352425', borderRadius: 12, padding: 10, marginTop: 10 }, confirmText: { fontSize: 14, color: '#ffd7d1', flexGrow: 1, flexBasis: 200 } });


const controlStyles = StyleSheet.create({
  control: { borderWidth: 2, borderColor: 'transparent' },
  focused: { borderColor: '#f5f1e9' },
  disabled: { opacity: 0.3 },
});
