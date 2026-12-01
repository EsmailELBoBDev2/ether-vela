// A dialog over the page (Versions, playlists, a library filter): its scrim dissolves in while the
// sheet rises a little and settles, and both leave the same way, quicker, before the modal closes.
// The shared motion of presence.tsx; under reduced motion it simply appears and goes.
import { useEffect, type ReactNode } from 'react';
import { Modal, Pressable, StyleSheet } from 'react-native';
import Animated, { useReducedMotion } from 'react-native-reanimated';
import { MOTION, presenceStyle, usePresence } from '../../presence';

export function SheetModal({ open, scrim, onRequestClose, still, dismissOnBackdrop, children }: {
  open: boolean;
  /** The scrim's colour. */
  scrim: string;
  onRequestClose(): void;
  /** Reduced motion; the system setting when not given. */
  still?: boolean;
  /** Whether pressing the scrim outside the sheet closes it. */
  dismissOnBackdrop?: boolean;
  /** The sheet laid out over the whole screen. */
  children: ReactNode;
}) {
  const system = useReducedMotion();
  const quiet = still ?? system;
  const { mounted, visible } = usePresence(open, MOTION.exit, quiet);
  useEffect(() => {
    if (!open || !dismissOnBackdrop || typeof document === 'undefined') return;
    // React Native Web handles Escape on keyup. Claim keydown before the title behind the sheet sees it.
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      event.stopPropagation();
      onRequestClose();
    };
    document.addEventListener('keydown', escape, true);
    return () => document.removeEventListener('keydown', escape, true);
  }, [open, dismissOnBackdrop, onRequestClose]);
  return (
    <Modal visible={mounted} transparent animationType="none" onRequestClose={onRequestClose} supportedOrientations={['portrait', 'landscape']}>
      <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: scrim }, presenceStyle(visible, { opacity: 0 }, quiet)]} />
      {open && dismissOnBackdrop ? <Pressable testID="sheet-backdrop" accessible={false} focusable={false}
        onPress={onRequestClose} style={StyleSheet.absoluteFill} /> : null}
      <Animated.View pointerEvents={open ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, presenceStyle(visible, { opacity: 0, y: 24, scale: 0.98 }, quiet)]}>
        {children}
      </Animated.View>
    </Modal>
  );
}
