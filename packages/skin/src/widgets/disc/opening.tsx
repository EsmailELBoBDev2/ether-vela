import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, Easing, StyleSheet, Text, View } from 'react-native';
import { msg, type DiscState } from '@vela/core';
import { FocusPressable } from '../../focus';

export function DiscOpening({ state, signedIn, error, onRetry, onCancel }: {
  state?: DiscState;
  signedIn: boolean;
  error?: string;
  onRetry(): void;
  onCancel(): void;
}) {
  const opening = signedIn && !error;
  const progress = state?.preparing ? state.progress : undefined;
  const label = error ?? msg(!signedIn ? 'ui.discUnavailable'
    : state?.progressHint === 'indexing_disc' ? 'ui.discIndexing' : 'ui.discOpening');
  return (
    <View style={styles.waiting}>
      {opening && (progress !== undefined && Number.isFinite(progress)
        ? <DiscProgress progress={Math.min(1, Math.max(0, progress))} label={label} />
        : <ActivityIndicator color="#fff" />)}
      <Text accessibilityLiveRegion="polite" style={styles.text}>{label}</Text>
      <View style={styles.actions}>
        {signedIn && error ? <StatusButton label={msg('ui.discRetry')} onPress={onRetry} preferred /> : null}
        <StatusButton label={msg('ui.cancel')} onPress={onCancel} preferred={!error || !signedIn} />
      </View>
    </View>
  );
}

function DiscProgress({ progress, label }: { progress: number; label: string }) {
  const [fill] = useState(() => new Animated.Value(0));
  useEffect(() => {
    const animation = Animated.timing(fill, {
      toValue: progress,
      duration: 650,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start();
    return () => animation.stop();
  }, [fill, progress]);
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
      testID="disc-preparation-progress" style={styles.track}>
      <Animated.View testID="disc-preparation-fill" style={[styles.fill, { transform: [{ scaleX: fill }] }]} />
    </View>
  );
}

function StatusButton({ label, onPress, preferred }: { label: string; onPress(): void; preferred?: boolean }) {
  const [focused, setFocused] = useState(false);
  return <FocusPressable accessibilityRole="button" hasTVPreferredFocus={preferred}
    onFocus={() => setFocused(true)} onBlur={() => setFocused(false)} onPress={onPress}
    style={[styles.button, focused && styles.focus]}>
    <Text style={styles.text}>{label}</Text>
  </FocusPressable>;
}

const styles = StyleSheet.create({
  waiting: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 16 },
  actions: { flexDirection: 'row', gap: 12 },
  button: { backgroundColor: '#252525', borderColor: '#252525', borderWidth: 2, borderRadius: 24, paddingHorizontal: 16, minHeight: 44, justifyContent: 'center' },
  focus: { borderColor: '#fff' },
  track: { width: '100%', maxWidth: 280, height: 6, borderRadius: 3, backgroundColor: '#404040', overflow: 'hidden' },
  fill: { flex: 1, backgroundColor: '#fff', transformOrigin: 'left center' },
  text: { color: '#fff', fontSize: 16, textAlign: 'center' },
});
