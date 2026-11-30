import { Dimensions, Platform } from 'react-native';
import { deviceProfile } from '@vela/player';
import { deviceFacts, renderTier, setLiteRender, type RenderTier } from '@vela/skin/src/device-tier';

let profile: Record<string, unknown> | null | undefined;
/** Measurement builds may force a tier (tools/perf); release builds never set it. */
const FORCED = process.env.EXPO_PUBLIC_VELA_RENDER_TIER;

export function appRenderTier(): RenderTier {
  const screen = Dimensions.get('screen');
  if (profile === undefined) {
    try { profile = deviceProfile(); } catch { profile = null; }
  }
  const chosen: RenderTier = FORCED === 'lite' || FORCED === 'full' ? FORCED
    : renderTier(deviceFacts(Platform.isTV, profile, { width: Math.round(screen.width * screen.scale), height: Math.round(screen.height * screen.scale) }));
  setLiteRender(chosen === 'lite');
  return chosen;
}
