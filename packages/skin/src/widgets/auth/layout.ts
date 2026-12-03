import type { Viewport } from '../../css';
import type { TvFocusMode } from '../../tv-focus';

/** Guided TV hosts either resize the app window for the IME or host Vela's own TV keyboard.
 * Applying KeyboardAvoidingView's height reduction as well can collapse the served TextInput
 * and make the TV keyboard restart focus. */
export function keyboardAvoidanceEnabled(tvFocusMode: TvFocusMode, isWeb: boolean): boolean {
  return !isWeb && tvFocusMode !== 'guided';
}

/** Sizes in the usable auth area. Height reduces decoration; only a small touch
 * viewport may change the form structure. Foldables/tablets keep the column. */
export function authLayout(viewport: Viewport, availableHeight = viewport.height, tv = false, touch = false) {
  const height = Math.max(0, availableHeight - viewport.insets.top - viewport.insets.bottom);
  const compact = !tv && touch && Math.min(viewport.width, viewport.height) < 600;
  const landscape = compact && viewport.width > viewport.height;
  const tight = height < 760;
  const short = height < 420;
  const padding = compact ? (height < 420 ? 8 : 16) : tight ? 16 : Math.max(28, viewport.height * 0.07);
  const logoHeight = short || (compact && height < 580) ? 0 : tight ? 44 : compact ? 64 : 104;
  const gap = short || (compact && tight) ? 8 : compact ? 16 : tight ? 12 : 24;
  const cardHeight = Math.max(0, height - padding * 2 - (logoHeight ? logoHeight + gap : 0));
  const minimal = compact && cardHeight < 330;
  return { compact, landscape, tight, minimal, padding, logoHeight, gap, cardHeight,
    inlineAlternatives: height < 580 && !compact && viewport.width >= 520,
    headingSize: tight ? 24 : compact ? 30 : 42 };
}
