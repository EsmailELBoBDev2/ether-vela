// ONE shared MenuScene renderer primitive for DVD and Blu-ray HDMV menus across web, TV, and mobile.
// Zero per-platform branches: hosts supply facts only (insets, viewport, pointer capability, video
// surface, sound player, muted, reducedMotion) and dispatch normalized DiscKeys via ref.handleKey().
import { nextButton as coreNextButton, type DiscKey, type MenuButton, type MenuScene } from '@vela/core';
import type { PlaybackPlan } from '../../../../protocol/types';
import { Image } from 'expo-image';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { Animated, Pressable, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { useOptionalHost } from '../../host';
import { buttonLabel, buttonSprite, resolveInitialFocus, spriteDurationMs, type ButtonVisualState } from './clock';
import { resolveSceneKey, type NextButtonFn } from './keys';
import {
  insetsFromViewport,
  scaleRect,
  sceneFrame,
  spriteScalingMode,
  stageSizeFromViewport,
  type DiscInsets,
  type SceneFrame,
} from './layout';
import { createDefaultSoundPlayer, resolveSoundUrl, type DiscSceneSoundPlayer } from './sound';
import { AtlasPreloader, DiscSprite, resolveImageSource, type DiscAssetResolver } from './sprite';

/** Cross-fade duration when `scene.id` changes to a new menu page. */
export const SCENE_CROSSFADE_MS = 220;

/** Minimum hold for the immediate `activated` sprite when the server stays on the same `scene.id`. */
const ACTIVATED_HOLD_MIN_MS = 280;

export interface DiscSceneBackgroundProps {
  plan: PlaybackPlan;
  loop: boolean;
  still?: string;
  muted: boolean;
}

export interface DiscSceneHandle {
  /** Handle a normalized DiscKey (directional, ok, digit0-9, back, etc.). Returns true if handled. */
  handleKey(key: DiscKey): boolean;
}

export interface DiscSceneProps {
  scene: MenuScene;
  /** Controlled focused button id (from `state.disc.focus`); falls back to `scene.focus`. */
  focus?: string;
  /** Host capability fact: enables pointer/touch hit-testing on button rects. */
  pointer: boolean;
  /** Safe-area insets inside the stage; falls back to the active SkinHost viewport insets. */
  insets?: DiscInsets;
  /** Optional explicit stage dimensions; measured via `onLayout` when mounted. */
  viewport?: { width: number; height: number };
  /** Called immediately when focus moves locally to a button. */
  onSelect(buttonId: string): void;
  /** Called immediately when a button is activated. */
  onActivate(buttonId: string): void;
  /** Called for disc keys that go to the server (e.g. `back`, menu, colour, transport keys). */
  onKey(key: DiscKey): void;
  /** Host-supplied player surface for `scene.background.kind === 'video'`. */
  renderVideo?: (props: DiscSceneBackgroundProps) => ReactNode;
  /** Optional resolver for scene asset URLs (defaults to SkinHost.image or `{ uri }`). */
  resolveAsset?: DiscAssetResolver;
  /** Plays `selectSound`, `activateSound`, and looping `scene.audio` (never called when `muted`). */
  playSound?: DiscSceneSoundPlayer;
  /** Silences button sounds, menu audio, and background video (default false; tests pass true). */
  muted?: boolean;
  /** Disables cross-fade transitions between scene ids (defaults to SkinHost.env.still). */
  reducedMotion?: boolean;
  /** Neighbour lookup override (defaults to `@vela/core`'s `nextButton`). */
  nextButton?: NextButtonFn;
  testID?: string;
}

interface OutgoingSnapshot {
  scene: MenuScene;
  focus?: string;
}

interface ActivationState {
  id: string;
  nonce: number;
}

export const DiscScene = forwardRef<DiscSceneHandle, DiscSceneProps>(function DiscScene(
  {
    scene,
    focus,
    pointer,
    insets,
    viewport,
    onSelect,
    onActivate,
    onKey,
    renderVideo,
    resolveAsset,
    playSound,
    muted = false,
    reducedMotion,
    nextButton = coreNextButton,
    testID = 'disc-scene',
  },
  ref,
) {
  const host = useOptionalHost();
  const assetResolver = useMemo<DiscAssetResolver | undefined>(
    () => resolveAsset ?? (host ? url => host.image(url) : undefined),
    [resolveAsset, host],
  );
  const defaultSound = useMemo(() => createDefaultSoundPlayer(), []);
  const soundPlayer = playSound ?? defaultSound;
  const stillMotion = reducedMotion ?? host?.env.still ?? false;

  // Measure the outer stage; fall back to explicit viewport or SkinHost viewport before first layout.
  const [measured, setMeasured] = useState<{ width: number; height: number } | null>(null);
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    setMeasured(prev =>
      prev && Math.abs(prev.width - width) < 0.5 && Math.abs(prev.height - height) < 0.5
        ? prev
        : { width, height },
    );
  }, []);

  const fallbackSize = viewport ?? stageSizeFromViewport(host?.viewport);
  const stageSize = measured && measured.width > 0 && measured.height > 0 ? measured : fallbackSize;
  const resolvedInsets = insets ?? insetsFromViewport(host?.viewport);

  // Instant local focus synchronized with scene changes and controlled focus updates.
  const [localFocus, setLocalFocus] = useState<string | undefined>(() => resolveInitialFocus(scene, focus));
  const [activated, setActivated] = useState<ActivationState | null>(null);
  const activationNonce = useRef(0);
  const activationTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const lastSceneId = useRef(scene.id);
  const lastPropFocus = useRef(focus);

  useEffect(() => () => clearTimeout(activationTimer.current), []);

  // Track scene changes synchronously so the outgoing snapshot is ready before paint (zero flash).
  const [outgoing, setOutgoing] = useState<OutgoingSnapshot | null>(null);
  const prevSnapshot = useRef<OutgoingSnapshot>({ scene, focus: localFocus });
  const fadeOpacity = useRef(new Animated.Value(1)).current;

  let effectiveFocus = resolveInitialFocus(scene, localFocus);
  let effectiveActivated = activated;

  if (scene.id !== lastSceneId.current) {
    lastSceneId.current = scene.id;
    lastPropFocus.current = focus;
    effectiveFocus = resolveInitialFocus(scene, focus);
    effectiveActivated = null;
    if (localFocus !== effectiveFocus) setLocalFocus(effectiveFocus);
    if (activated !== null) setActivated(null);
  } else if (focus !== lastPropFocus.current) {
    lastPropFocus.current = focus;
    effectiveFocus = resolveInitialFocus(scene, focus);
    if (localFocus !== effectiveFocus) setLocalFocus(effectiveFocus);
  }

  useLayoutEffect(() => {
    const prev = prevSnapshot.current;
    if (prev.scene.id !== scene.id) {
      clearTimeout(activationTimer.current);
      if (stillMotion) {
        setOutgoing(null);
        fadeOpacity.setValue(1);
      } else {
        setOutgoing(prev);
        fadeOpacity.stopAnimation();
        fadeOpacity.setValue(0);
        // Feature-detect DOM absence for native animated driver without platform branches.
        const useNativeDriver = typeof document === 'undefined';
        Animated.timing(fadeOpacity, {
          toValue: 1,
          duration: SCENE_CROSSFADE_MS,
          useNativeDriver,
        }).start(({ finished }) => {
          if (finished) setOutgoing(null);
        });
      }
    }
    prevSnapshot.current = { scene, focus: effectiveFocus };
  }, [scene, effectiveFocus, stillMotion, fadeOpacity]);

  // Separate menu audio (when not part of the background video and not an overlay).
  const menuAudioUrl = !muted && !scene.overlay ? scene.audio?.url : undefined;
  const menuAudioLoop = Boolean(scene.audio?.loop);
  useEffect(() => {
    if (!menuAudioUrl) return;
    const stop = soundPlayer(menuAudioUrl, { loop: menuAudioLoop });
    return () => {
      if (typeof stop === 'function') stop();
    };
  }, [menuAudioUrl, menuAudioLoop, soundPlayer]);

  const triggerSound = useCallback(
    (soundKey: string | undefined) => {
      if (muted) return;
      const url = resolveSoundUrl(scene, soundKey);
      if (url) soundPlayer(url, { loop: false });
    },
    [muted, scene, soundPlayer],
  );

  const selectButton = useCallback(
    (button: MenuButton) => {
      clearTimeout(activationTimer.current);
      setActivated(null);
      setLocalFocus(button.id);
      triggerSound(button.selectSound);
      onSelect(button.id);
    },
    [onSelect, triggerSound],
  );

  const activateButton = useCallback(
    (button: MenuButton) => {
      clearTimeout(activationTimer.current);
      const nonce = ++activationNonce.current;
      setLocalFocus(button.id);
      setActivated({ id: button.id, nonce });
      triggerSound(button.activateSound);
      onActivate(button.id);
      const holdMs = Math.max(ACTIVATED_HOLD_MIN_MS, spriteDurationMs(button.activated));
      activationTimer.current = setTimeout(() => {
        setActivated(curr => (curr?.nonce === nonce ? null : curr));
      }, holdMs);
    },
    [onActivate, triggerSound],
  );

  const handleKey = useCallback(
    (key: DiscKey): boolean => {
      const resolution = resolveSceneKey(scene, effectiveFocus, key, nextButton);
      switch (resolution.kind) {
        case 'select':
          selectButton(resolution.button);
          return true;
        case 'activate':
          // Auto-activate sends one activation directly (playing selectSound locally first) so the
          // server does not receive a duplicate select + activate pair for the same transition.
          if (resolution.selectFirst) triggerSound(resolution.button.selectSound);
          activateButton(resolution.button);
          return true;
        case 'key':
          onKey(resolution.key);
          return true;
        case 'noop':
          return false;
      }
    },
    [scene, effectiveFocus, nextButton, selectButton, activateButton, triggerSound, onKey],
  );

  useImperativeHandle(ref, () => ({ handleKey }), [handleKey]);

  const handleButtonHover = useCallback(
    (button: MenuButton) => {
      if (button.disabled || button.id === effectiveFocus) return;
      if (button.autoActivate) {
        triggerSound(button.selectSound);
        activateButton(button);
        return;
      }
      selectButton(button);
    },
    [effectiveFocus, selectButton, activateButton, triggerSound],
  );

  const handleButtonPress = useCallback(
    (button: MenuButton) => {
      if (button.disabled) return;
      activateButton(button);
    },
    [activateButton],
  );

  const activeFrame = useMemo(
    () => sceneFrame(stageSize, resolvedInsets, scene),
    [stageSize, resolvedInsets, scene],
  );
  const outgoingFrame = useMemo(
    () => (outgoing ? sceneFrame(stageSize, resolvedInsets, outgoing.scene) : null),
    [outgoing, stageSize, resolvedInsets],
  );

  return (
    <View
      testID={testID}
      accessibilityRole="menu"
      accessibilityLabel="Disc menu"
      onLayout={onLayout}
      pointerEvents={scene.overlay ? 'box-none' : 'auto'}
      style={[styles.stage, !scene.overlay && styles.opaque]}
    >
      {outgoing && outgoingFrame ? (
        <View
          key={`outgoing-${outgoing.scene.id}`}
          testID="disc-scene-outgoing"
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
          <SceneCanvas
            scene={outgoing.scene}
            frame={outgoingFrame}
            focus={outgoing.focus}
            activated={null}
            pointer={false}
            interactive={false}
            allowVideo={false}
            muted
            resolveAsset={assetResolver}
          />
        </View>
      ) : null}

      <Animated.View
        key={`active-${scene.id}`}
        testID="disc-scene-active"
        pointerEvents={scene.overlay ? 'box-none' : 'auto'}
        style={[StyleSheet.absoluteFill, { opacity: fadeOpacity }]}
      >
        <SceneCanvas
          scene={scene}
          frame={activeFrame}
          focus={effectiveFocus}
          activated={effectiveActivated}
          pointer={pointer}
          interactive
          allowVideo
          muted={muted}
          renderVideo={renderVideo}
          resolveAsset={assetResolver}
          onButtonHover={handleButtonHover}
          onButtonPress={handleButtonPress}
        />
      </Animated.View>
    </View>
  );
});

interface SceneCanvasProps {
  scene: MenuScene;
  frame: SceneFrame;
  focus?: string;
  activated: ActivationState | null;
  pointer: boolean;
  interactive: boolean;
  allowVideo: boolean;
  muted: boolean;
  renderVideo?: (props: DiscSceneBackgroundProps) => ReactNode;
  resolveAsset?: DiscAssetResolver;
  onButtonHover?: (button: MenuButton) => void;
  onButtonPress?: (button: MenuButton) => void;
}

function SceneCanvas({
  scene,
  frame,
  focus,
  activated,
  pointer,
  interactive,
  allowVideo,
  muted,
  renderVideo,
  resolveAsset,
  onButtonHover,
  onButtonPress,
}: SceneCanvasProps) {
  const scaling = spriteScalingMode(scene, frame);
  const bg = scene.overlay ? undefined : scene.background;
  const stillUrl = bg?.kind === 'still' ? bg.url : bg?.kind === 'video' ? bg.still : undefined;
  const stillSource = useMemo(
    () => (stillUrl ? resolveImageSource(stillUrl, resolveAsset) : null),
    [stillUrl, resolveAsset],
  );

  if (frame.width <= 0 || frame.height <= 0) {
    return interactive ? <AtlasPreloader scene={scene} resolveAsset={resolveAsset} /> : null;
  }

  return (
    <View
      testID={interactive ? 'disc-scene-frame' : undefined}
      pointerEvents={scene.overlay ? 'box-none' : 'auto'}
      style={{
        position: 'absolute',
        left: frame.left,
        top: frame.top,
        width: frame.width,
        height: frame.height,
        overflow: 'hidden',
      }}
    >
      {interactive ? <AtlasPreloader scene={scene} resolveAsset={resolveAsset} /> : null}

      {/* Background (omitted for overlay scenes so the playing title shows underneath). */}
      {stillSource ? (
        <View
          testID={interactive ? 'disc-scene-still' : undefined}
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          {...({ dataSet: { discScaling: 'smooth' } } as object)}
          style={StyleSheet.absoluteFill}
        >
          <Image
            source={stillSource}
            contentFit="fill"
            cachePolicy="memory-disk"
            allowDownscaling={false}
            transition={0}
            priority="high"
            loading="eager"
            style={StyleSheet.absoluteFill}
          />
        </View>
      ) : null}

      {allowVideo && bg?.kind === 'video' && renderVideo ? (
        <View
          testID={interactive ? 'disc-scene-video' : undefined}
          pointerEvents="none"
          accessible={false}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
          {renderVideo({ plan: bg.plan, loop: bg.loop, still: bg.still, muted })}
        </View>
      ) : null}

      {/* Non-button graphic layers in authored paint order. */}
      {scene.layers.map(layer => {
        const box = scaleRect(layer.rect, frame);
        if (box.width <= 0 || box.height <= 0) return null;
        return (
          <View
            key={layer.id}
            testID={interactive ? `disc-layer-${layer.id}` : undefined}
            pointerEvents="none"
            accessible={false}
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              position: 'absolute',
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
              overflow: 'hidden',
            }}
          >
            <DiscSprite
              sprite={layer.sprite}
              box={box}
              scaling={scaling}
              resetKey={`${scene.id}:${layer.id}`}
              resolveAsset={resolveAsset}
            />
          </View>
        );
      })}

      {/* Buttons in paint order: normal, selected, or activated sprites plus pointer hit targets. */}
      {scene.buttons.map((button, index) => {
        const box = scaleRect(button.rect, frame);
        if (box.width <= 0 || box.height <= 0) return null;
        const disabled = Boolean(button.disabled);
        const isActivated = !disabled && activated?.id === button.id;
        const isSelected = !disabled && focus === button.id;
        const visualState: ButtonVisualState = isActivated ? 'activated' : isSelected ? 'selected' : 'normal';
        const sprite = buttonSprite(button, visualState);
        const label = buttonLabel(button, index);
        const spriteResetKey = isActivated
          ? `${scene.id}:${button.id}:activated:${activated?.nonce ?? 0}`
          : `${scene.id}:${button.id}:${visualState}`;
        const buttonBoxStyle = {
          position: 'absolute' as const,
          left: box.left,
          top: box.top,
          width: box.width,
          height: box.height,
          overflow: 'hidden' as const,
        };
        const content = sprite ? (
          <DiscSprite
            sprite={sprite}
            box={box}
            scaling={scaling}
            resetKey={spriteResetKey}
            resolveAsset={resolveAsset}
            testID={interactive ? `disc-button-sprite-${button.id}` : undefined}
          />
        ) : null;

        if (interactive && pointer && !disabled) {
          return (
            <Pressable
              key={button.id}
              testID={`disc-button-${button.id}`}
              accessible
              focusable={false}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ selected: isSelected || isActivated, disabled: false }}
              aria-selected={isSelected || isActivated}
              {...({
                dataSet: {
                  discButton: button.id,
                  discState: visualState,
                },
              } as object)}
              onHoverIn={() => onButtonHover?.(button)}
              onPress={() => onButtonPress?.(button)}
              style={buttonBoxStyle}
            >
              {content}
            </Pressable>
          );
        }

        return (
          <View
            key={button.id}
            testID={interactive ? `disc-button-${button.id}` : undefined}
            pointerEvents="none"
            accessible={interactive}
            accessibilityRole="button"
            accessibilityLabel={label}
            accessibilityState={{ selected: isSelected || isActivated, disabled }}
            aria-selected={isSelected || isActivated}
            {...({
              dataSet: {
                discButton: button.id,
                discState: visualState,
              },
            } as object)}
            style={buttonBoxStyle}
          >
            {content}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  stage: {
    flex: 1,
    position: 'relative',
    backgroundColor: 'transparent',
  },
  opaque: {
    backgroundColor: '#000',
  },
});
