// Back to top: a small floating control over a guide scrolled deep (pointer, touch and keyboard;
// a TV remote has Back for this). It takes the guide back to its first channel at now.
import { View } from 'react-native';
import { msg } from '@vela/core';
import type { GuideLook } from './look';
import { Glyph, Line, Press } from './parts';
import { useHost } from '../../host';

const PHONE_TOP_SIZE = 44;
const PHONE_TOP_GUTTER = 8;
export const PHONE_TOP_CLEARANCE = PHONE_TOP_SIZE + 2 * PHONE_TOP_GUTTER;

export function BackToTop({ look, onPress, phone = false }: { look: GuideLook; phone?: boolean; onPress(): void }) {
  const { insets } = useHost().viewport;
  return (
    <View pointerEvents="box-none" testID={phone ? 'guide-to-top' : undefined}
      style={{ position: 'absolute', right: (phone ? PHONE_TOP_GUTTER : 16) + insets.right, bottom: (phone ? PHONE_TOP_GUTTER : 16) + insets.bottom, zIndex: 20 }}>
      <Press
        lift
        label={msg('live.backToTop')}
        testID="guide-back-to-top"
        role="button"
        onPress={onPress}
        style={({ hovered, focused, pressed }) => ({
          flexDirection: 'row',
          alignItems: 'center',
          gap: 8,
          ...(phone ? { width: PHONE_TOP_SIZE, height: PHONE_TOP_SIZE, borderRadius: PHONE_TOP_SIZE / 2, justifyContent: 'center' } : {
            height: 40, paddingLeft: 12, paddingRight: 16, borderRadius: look.radiusControl,
          }),
          borderWidth: 1,
          borderColor: look.edge,
          backgroundColor: hovered ? look.ui.raised : look.ui.popover,
          transform: [{ scale: pressed ? 0.96 : 1 }],
          boxShadow: focused
            ? `0px 0px 0px 2px ${look.accent}, 0px 12px 32px ${look.shadow}`
            : `0px 12px 32px ${look.shadow}`,
        })}
      >
        {phone ? <Glyph name="arrow-up" size={18} color={look.ink} /> : <>
          <View style={{ transform: [{ rotate: '90deg' }] }}>
            <Glyph name="back" size={16} color={look.ink} />
          </View>
          <Line look={look} size={14} weight={600}>{msg('live.backToTop')}</Line>
        </>}
      </Press>
    </View>
  );
}
