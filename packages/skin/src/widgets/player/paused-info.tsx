import { Text, View } from 'react-native';
import type { PlayerLook } from './look';

/** Measure an unwrapped copy so an episode is only shown when its full title fits. */
export function PausedInfoContent({
  look, episodeLine, showEpisode, inset, onEpisodeWidth,
}: {
  look: PlayerLook;
  episodeLine: string;
  showEpisode: boolean;
  inset: number;
  onEpisodeWidth(width: number): void;
}) {
  const text = {
    ...look.factText(look.ink),
    lineHeight: Math.max(look.size(17), look.factLineHeight),
    includeFontPadding: false,
  };
  return (
    <>
      <View
        pointerEvents="none"
        aria-hidden
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ position: 'absolute', left: 0, top: 0, width: 10000, opacity: 0, alignItems: 'flex-start' }}
      >
        <Text key={episodeLine} numberOfLines={1} style={text}
          onLayout={event => onEpisodeWidth(event.nativeEvent.layout.width)}>{episodeLine}</Text>
      </View>
      {showEpisode ? (
        <Text numberOfLines={1} style={[text, { marginHorizontal: inset, flexShrink: 0 }]}>{episodeLine}</Text>
      ) : null}
    </>
  );
}
