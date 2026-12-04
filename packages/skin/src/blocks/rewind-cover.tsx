import { View } from 'react-native';
import { Glyph } from '../widgets/common/controls';
import { useMediaLook } from '../widgets/media/parts';

export function RewindCover({ size }: { size: number }) {
  const m = useMediaLook();
  return (
    <View style={[{ width: size, height: size, borderRadius: size > 100 ? 8 : 4, alignItems: 'center', justifyContent: 'center' },
      m.box({ 'background-image': `linear-gradient(135deg, ${m.ui.accent} 0%, #6d3b9e 52%, #1d2642 100%)`, ...(size > 100 ? { 'box-shadow': '0px 22px 48px -16px rgba(0,0,0,0.7)' } : {}) })]}>
      <Glyph symbol="sparkles" size={size * 0.4} color="#ffffff" />
    </View>
  );
}
