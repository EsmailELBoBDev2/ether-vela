// The watch keeps one video view mounted while the chrome changes its presentation.
import { useEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Platform, StyleSheet, View } from 'react-native';
import { HostContext, type SkinHost } from '../../host';
import { WatchPlayerChrome } from './chrome';
import { PlayerChromeContext, type PlayerChromeState } from './context';
import type { CaptionInsets } from '@vela/player-api';
import { watchFrames, watchWidth } from './fold-layout';
import { usePlayerLook } from './look';
import { UpNextBackdrop } from './up-next-card';
import { upNextStrips } from './up-next-strips';

interface Props {
  host: SkinHost;
  state: PlayerChromeState;
  /** A disc popup temporarily takes over input above the same playing picture. */
  overlay?: ReactNode;
  /** The player composites its video beneath the page (onVideoBeneathPage): nothing may cover the picture. */
  videoBeneathPage?: boolean;
  children: ReactNode | ((insets: CaptionInsets | undefined) => ReactNode);
}

export function WatchSurface(props: Props) {
  return (
    <HostContext.Provider value={props.host}>
      <PlayerChromeContext.Provider value={props.state}>
        <WatchStage {...props} />
      </PlayerChromeContext.Provider>
    </HostContext.Provider>
  );
}

function WatchStage({ host, state, children, overlay, videoBeneathPage }: Props) {
  const [insets, setInsets] = useState<CaptionInsets>();
  const [cursorHidden, setCursorHidden] = useState(false);
  const [upNext, setUpNext] = useState(false);
  const [progress] = useState(() => new Animated.Value(0));
  const look = usePlayerLook();
  const { picture, chrome } = watchFrames(host.viewport);
  const width = watchWidth(host.viewport);
  const { height } = host.viewport;
  const safeWidth = width - chrome.left - chrome.right;
  const safeHeight = height - chrome.top - chrome.bottom;
  const portrait = safeHeight > safeWidth;
  const previewWidth = Math.max(0, Math.min(safeWidth * (portrait ? 0.8 : 0.28), safeHeight * 0.43 * 16 / 9));
  const margin = Math.round(Math.min(safeWidth * 0.05, look.size(72)));
  const right = chrome.right + (portrait ? (safeWidth - previewWidth) / 2 : margin);
  const top = chrome.top + Math.max(12, Math.min(margin, safeHeight * 0.055));
  const preview = { right, top, left: width - right - previewWidth, bottom: height - top - previewWidth * 9 / 16 };
  const at = (from: number, to: number) => progress.interpolate({ inputRange: [0, 1], outputRange: [from, to] });
  const episode = overlay ? undefined : state.nextEpisode?.episode;
  const active = upNext && !!episode;

  useEffect(() => {
    if (look.still) {
      progress.setValue(active ? 1 : 0);
      return;
    }
    // Animate the view's actual bounds so a hardware video surface follows the same frame.
    const animation = Animated.timing(progress, {
      toValue: active ? 1 : 0, duration: 650, easing: Easing.inOut(Easing.cubic), useNativeDriver: false,
    });
    animation.start();
    return () => animation.stop();
  }, [active, look.still, progress]);

  return (
    <View style={styles.stage} testID="watch-stage"
      {...(Platform.OS === 'web' ? { dataSet: { velaDirectionScope: '' } } : {})}
      nativeID={host.playerPointer && !overlay && cursorHidden ? 'watch-stage-cursor-hidden' : undefined}>
      {episode ? <UpNextBackdrop episode={episode} look={look} progress={progress} portrait={portrait}
        around={videoBeneathPage ? { strips: upNextStrips(picture, preview, width, height), width, height } : undefined} /> : null}
      <Animated.View pointerEvents="box-none" testID="watch-picture"
        style={[StyleSheet.absoluteFill, {
          left: at(picture.left, preview.left), right: at(picture.right, preview.right),
          top: at(picture.top, preview.top), bottom: at(picture.bottom, preview.bottom),
          borderRadius: at(0, look.radiusPanel), backgroundColor: look.page,
          shadowColor: look.shadow, shadowOpacity: at(0, 0.55), shadowRadius: look.size(20),
          shadowOffset: { width: 0, height: look.size(7) },
        }]}>
        <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, {
          overflow: 'hidden', borderRadius: at(0, look.radiusPanel),
        }]}>
          {typeof children === 'function' ? children(active ? undefined : insets) : children}
        </Animated.View>
      </Animated.View>
      <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { zIndex: 1 }]}>
        {overlay ?? <WatchPlayerChrome onCaptionInsets={setInsets} onUpNextVisible={setUpNext} onCursorHidden={host.playerPointer ? setCursorHidden : undefined} />}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: '#000' },
});
