import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MenuButton, MenuScene, Sprite } from '@vela/core';
import {
  getAtlasSize,
  resetAtlasCache,
  setAtlasSize,
  subscribeAtlasSize,
} from '../src/widgets/disc/atlas';
import {
  buttonLabel,
  buttonSprite,
  collectAtlasUrls,
  nextFrameDelayMs,
  resolveInitialFocus,
  spriteDurationMs,
  spriteFrame,
} from '../src/widgets/disc/clock';
import {
  mapKeyboardKey,
  mapRemoteKey,
  resolveSceneKey,
} from '../src/widgets/disc/keys';
import {
  hitTestButton,
  hitTestStage,
  insetsFromViewport,
  scaleRect,
  sceneFrame,
  spriteCropRect,
  spriteScalingMode,
  stageSizeFromViewport,
  ZERO_INSETS,
} from '../src/widgets/disc/layout';
import { resolveSoundUrl } from '../src/widgets/disc/sound';

const atlasSprite = (atlas: string, x: number, y: number, w = 200, h = 60): Sprite => ({
  atlas,
  frames: [{ rect: { x, y, width: w, height: h }, durationMs: 0 }],
  loop: false,
});

const animatedSprite = (atlas: string, loop: boolean): Sprite => ({
  atlas,
  frames: [
    { rect: { x: 0, y: 0, width: 100, height: 50 }, durationMs: 120 },
    { rect: { x: 100, y: 0, width: 100, height: 50 }, durationMs: 180 },
    { rect: { x: 200, y: 0, width: 100, height: 50 }, durationMs: 200 },
  ],
  loop,
});

const sampleScene = (overrides: Partial<MenuScene> = {}): MenuScene => ({
  id: 'main-menu',
  width: 720,
  height: 480,
  aspect: '16:9',
  overlay: false,
  background: { kind: 'still', url: 'https://ether.test/disc/bg.png' },
  layers: [
    { id: 'logo', rect: { x: 60, y: 40, width: 200, height: 80 }, sprite: atlasSprite('https://ether.test/disc/atlas.png', 0, 0, 200, 80) },
  ],
  buttons: [
    {
      id: 'play',
      rect: { x: 100, y: 200, width: 200, height: 50 },
      selected: atlasSprite('https://ether.test/disc/atlas.png', 0, 100, 200, 50),
      activated: atlasSprite('https://ether.test/disc/atlas.png', 200, 100, 200, 50),
      neighbours: { down: 'disabled-mid', right: 'auto-next' },
      selectSound: 'move',
      activateSound: 'confirm',
      number: 1,
      label: 'Play Movie',
    },
    {
      id: 'disabled-mid',
      rect: { x: 100, y: 260, width: 200, height: 50 },
      neighbours: { up: 'play', down: 'chapters' },
      disabled: true,
      number: 2,
    },
    {
      id: 'chapters',
      rect: { x: 100, y: 320, width: 200, height: 50 },
      normal: atlasSprite('https://ether.test/disc/atlas.png', 0, 160, 200, 50),
      selected: animatedSprite('https://ether.test/disc/anim.png', true),
      neighbours: { up: 'disabled-mid' },
      number: 3,
    },
    {
      id: 'auto-next',
      rect: { x: 450, y: 200, width: 120, height: 50 },
      neighbours: { left: 'play' },
      autoActivate: true,
      number: 4,
    },
  ],
  focus: 'play',
  sounds: {
    move: 'https://ether.test/disc/move.wav',
    confirm: 'https://ether.test/disc/confirm.wav',
  },
  ...overrides,
});

afterEach(() => {
  resetAtlasCache();
});

describe('disc scene layout & letterboxing', () => {
  test('pillarboxes a 4:3 DVD scene inside a 16:9 TV safe area', () => {
    const frame = sceneFrame(
      { width: 1920, height: 1080 },
      { top: 40, bottom: 40, left: 60, right: 60 },
      { width: 720, height: 480, aspect: '4:3' },
    );
    // Safe box is 1800 x 1000; 4:3 inside height 1000 => width 1333.333...
    expect(frame.height).toBeCloseTo(1000, 6);
    expect(frame.width).toBeCloseTo(4000 / 3, 6);
    expect(frame.top).toBeCloseTo(40, 6);
    expect(frame.left).toBeCloseTo(60 + (1800 - 4000 / 3) / 2, 6);
    expect(frame.scaleX).toBeCloseTo((4000 / 3) / 720, 6);
    expect(frame.scaleY).toBeCloseTo(1000 / 480, 6);
  });

  test('letterboxes a 16:9 Blu-ray scene inside a tall phone safe area', () => {
    const frame = sceneFrame(
      { width: 390, height: 844 },
      { top: 59, bottom: 34, left: 0, right: 0 },
      { width: 1920, height: 1080, aspect: '16:9' },
    );
    expect(frame.width).toBeCloseTo(390, 6);
    expect(frame.height).toBeCloseTo(390 * (9 / 16), 6);
    expect(frame.left).toBe(0);
    expect(frame.top).toBeCloseTo(59 + (751 - 390 * (9 / 16)) / 2, 6);
    // Square pixels on 1920x1080 16:9.
    expect(frame.scaleX).toBeCloseTo(frame.scaleY, 6);
  });

  test('maps anamorphic 720x480 16:9 DVD button rects to exact display positions', () => {
    const frame = sceneFrame(
      { width: 1280, height: 720 },
      ZERO_INSETS,
      { width: 720, height: 480, aspect: '16:9' },
    );
    const box = scaleRect({ x: 360, y: 240, width: 180, height: 120 }, frame);
    expect(box.left).toBeCloseTo(640, 6);
    expect(box.top).toBeCloseTo(360, 6);
    expect(box.width).toBeCloseTo(320, 6);
    expect(box.height).toBeCloseTo(180, 6);
  });

  test('extracts insets and full stage width from SkinHost Viewport with sides', () => {
    const viewport = {
      width: 720,
      height: 390,
      insets: { top: 0, right: 0, bottom: 21, left: 0 },
      sides: { left: 59, right: 59 },
    };
    expect(insetsFromViewport(viewport)).toEqual({ top: 0, right: 59, bottom: 21, left: 59 });
    expect(stageSizeFromViewport(viewport)).toEqual({ width: 838, height: 390 });
  });

  test('chooses pixelated scaling for upscaled DVD subpictures and smooth for Blu-ray or downscaled', () => {
    expect(spriteScalingMode({ width: 720, height: 480 }, { width: 1920, height: 1080 })).toBe('pixelated');
    expect(spriteScalingMode({ width: 720, height: 576 }, { width: 1440, height: 1080 })).toBe('pixelated');
    expect(spriteScalingMode({ width: 720, height: 480 }, { width: 390, height: 219 })).toBe('smooth');
    expect(spriteScalingMode({ width: 1920, height: 1080 }, { width: 1920, height: 1080 })).toBe('smooth');
    expect(spriteScalingMode({ width: 1920, height: 1080 }, { width: 3840, height: 2160 })).toBe('smooth');
  });

  test('computes pixel-exact sprite atlas crops including non-zero offsets and anamorphic scale', () => {
    const crop = spriteCropRect(
      { width: 320, height: 90 },
      { x: 200, y: 100, width: 160, height: 60 },
      { width: 640, height: 240 },
    );
    // sx = 320 / 160 = 2, sy = 90 / 60 = 1.5
    expect(crop.left).toBeCloseTo(-400, 6);
    expect(crop.top).toBeCloseTo(-150, 6);
    expect(crop.width).toBeCloseTo(1280, 6);
    expect(crop.height).toBeCloseTo(360, 6);
  });

  test('hit-tests enabled buttons in reverse paint order and skips disabled buttons', () => {
    const scene = sampleScene({
      buttons: [
        { id: 'under', rect: { x: 100, y: 100, width: 200, height: 100 }, neighbours: {} },
        { id: 'over', rect: { x: 150, y: 120, width: 200, height: 100 }, neighbours: {} },
        { id: 'disabled-top', rect: { x: 150, y: 120, width: 200, height: 100 }, neighbours: {}, disabled: true },
      ],
    });
    const frame = sceneFrame({ width: 1440, height: 960 }, ZERO_INSETS, { width: 720, height: 480, aspect: '16:9' });
    // Overlap point inside both `under` and `over` (covered by disabled-top): `over` wins.
    const x = 160 * frame.scaleX;
    const y = 130 * frame.scaleY;
    expect(hitTestButton(scene, frame, x, y)?.id).toBe('over');
    // Left edge only inside `under`.
    expect(hitTestButton(scene, frame, 110 * frame.scaleX, 110 * frame.scaleY)?.id).toBe('under');
    // Stage coordinates account for letterbox offsets.
    expect(hitTestStage(scene, frame, frame.left + x, frame.top + y)?.id).toBe('over');
    expect(hitTestStage(scene, frame, 0, 0)).toBeUndefined();
  });
});

describe('disc scene sprite clock, labels, and state helpers', () => {
  test('resolves button sprites per visual state without inventing normal DVD art', () => {
    const scene = sampleScene();
    const dvdPlay = scene.buttons[0]!;
    expect(buttonSprite(dvdPlay, 'normal')).toBeUndefined();
    expect(buttonSprite(dvdPlay, 'selected')).toBe(dvdPlay.selected);
    expect(buttonSprite(dvdPlay, 'activated')).toBe(dvdPlay.activated);

    const noActivated: MenuButton = { ...dvdPlay, activated: undefined };
    expect(buttonSprite(noActivated, 'activated')).toBe(dvdPlay.selected);
  });

  test('computes accessible labels with Button N fallback', () => {
    expect(buttonLabel({ id: 'a', rect: { x: 0, y: 0, width: 10, height: 10 }, neighbours: {}, label: ' Play ' }, 0)).toBe('Play');
    expect(buttonLabel({ id: 'b', rect: { x: 0, y: 0, width: 10, height: 10 }, neighbours: {}, number: 3 }, 0)).toBe('Button 3');
    expect(buttonLabel({ id: 'c', rect: { x: 0, y: 0, width: 10, height: 10 }, neighbours: {} }, 4)).toBe('Button 5');
  });

  test('schedules exact frame boundaries and returns null for stills or finished non-looping sprites', () => {
    const still = atlasSprite('https://ether.test/still.png', 0, 0);
    expect(nextFrameDelayMs(still, 0)).toBeNull();

    const looping = animatedSprite('https://ether.test/anim.png', true);
    expect(spriteDurationMs(looping)).toBe(500);
    expect(spriteFrame(looping, 0)?.rect.x).toBe(0);
    expect(nextFrameDelayMs(looping, 0)).toBe(120);
    expect(nextFrameDelayMs(looping, 120)).toBe(180);
    expect(spriteFrame(looping, 300)?.rect.x).toBe(200);
    expect(nextFrameDelayMs(looping, 300)).toBe(200);
    expect(nextFrameDelayMs(looping, 500)).toBe(120);

    const once = animatedSprite('https://ether.test/once.png', false);
    expect(nextFrameDelayMs(once, 0)).toBe(120);
    expect(nextFrameDelayMs(once, 120)).toBe(180);
    // Once on final frame (index 2, 300..500), holds forever -> no timer needed.
    expect(spriteFrame(once, 300)?.rect.x).toBe(200);
    expect(nextFrameDelayMs(once, 300)).toBeNull();
    expect(nextFrameDelayMs(once, 999)).toBeNull();
  });

  test('collects unique atlas URLs across layers and all button states', () => {
    const urls = collectAtlasUrls(sampleScene());
    expect(urls).toEqual(['https://ether.test/disc/atlas.png', 'https://ether.test/disc/anim.png']);
  });

  test('resolves initial focus skipping disabled targets', () => {
    const scene = sampleScene({ focus: 'disabled-mid' });
    expect(resolveInitialFocus(scene)).toBe('play');
    expect(resolveInitialFocus(scene, 'chapters')).toBe('chapters');
    expect(resolveInitialFocus(scene, 'disabled-mid')).toBe('play');
  });
});

describe('disc scene key mapping & input resolution', () => {
  test('maps keyboard and TV remote events to normalized DiscKeys', () => {
    expect(mapKeyboardKey('ArrowUp')).toBe('up');
    expect(mapKeyboardKey('Enter')).toBe('ok');
    expect(mapKeyboardKey(' ')).toBe('ok');
    expect(mapKeyboardKey('Escape')).toBe('back');
    expect(mapKeyboardKey('3')).toBe('digit3');
    expect(mapKeyboardKey('a')).toBeNull();

    expect(mapRemoteKey('down')).toBe('down');
    expect(mapRemoteKey('swipeLeft')).toBe('left');
    expect(mapRemoteKey('select')).toBe('ok');
    expect(mapRemoteKey('menu')).toBe('back');
    expect(mapRemoteKey('playPause')).toBe('play');
    expect(mapRemoteKey('9')).toBe('digit9');
    expect(mapRemoteKey('unknown')).toBeNull();
  });

  test('moves focus locally via nextButton, skips disabled buttons, and triggers autoActivate', () => {
    const scene = sampleScene();
    // Down from play skips disabled-mid and lands on chapters.
    expect(resolveSceneKey(scene, 'play', 'down')).toEqual({ kind: 'select', button: scene.buttons[2]! });
    // Dead end up from play is a noop.
    expect(resolveSceneKey(scene, 'play', 'up')).toEqual({ kind: 'noop' });
    // Right from play lands on auto-next which has autoActivate: true.
    expect(resolveSceneKey(scene, 'play', 'right')).toEqual({
      kind: 'activate',
      button: scene.buttons[3]!,
      selectFirst: true,
    });
    // ok activates current focus.
    expect(resolveSceneKey(scene, 'chapters', 'ok')).toEqual({
      kind: 'activate',
      button: scene.buttons[2]!,
      selectFirst: false,
    });
  });

  test('selects by button number, triggers autoActivate on digit, and forwards unmatched digits & back', () => {
    const scene = sampleScene();
    expect(resolveSceneKey(scene, 'play', 'digit3')).toEqual({ kind: 'select', button: scene.buttons[2]! });
    expect(resolveSceneKey(scene, 'play', 'digit4')).toEqual({
      kind: 'activate',
      button: scene.buttons[3]!,
      selectFirst: true,
    });
    // Button 2 is disabled, so digit2 forwards to the server VM rather than selecting a disabled button.
    expect(resolveSceneKey(scene, 'play', 'digit2')).toEqual({ kind: 'key', key: 'digit2' });
    expect(resolveSceneKey(scene, 'play', 'back')).toEqual({ kind: 'key', key: 'back' });
    expect(resolveSceneKey(scene, 'play', 'topMenu')).toEqual({ kind: 'key', key: 'topMenu' });
  });
});

describe('disc scene sounds, atlas cache, and platform-branch invariants', () => {
  test('resolves scene sound keys safely', () => {
    const scene = sampleScene();
    expect(resolveSoundUrl(scene, 'move')).toBe('https://ether.test/disc/move.wav');
    expect(resolveSoundUrl(scene, 'missing')).toBeUndefined();
    expect(resolveSoundUrl(scene, undefined)).toBeUndefined();
  });

  test('caches atlas dimensions and notifies subscribers once per change', () => {
    let calls = 0;
    const unsub = subscribeAtlasSize(() => { calls++; });
    expect(getAtlasSize('https://ether.test/a.png')).toBeUndefined();
    setAtlasSize('https://ether.test/a.png', { width: 512, height: 256 });
    expect(getAtlasSize('https://ether.test/a.png')).toEqual({ width: 512, height: 256 });
    expect(calls).toBe(1);
    // Setting identical size does not re-notify.
    setAtlasSize('https://ether.test/a.png', { width: 512, height: 256 });
    expect(calls).toBe(1);
    unsub();
  });

  test('contains zero per-platform branches (Platform.OS / isTV / isPad) in widgets/disc', () => {
    const dir = join(import.meta.dir, '../src/widgets/disc');
    const files = readdirSync(dir).filter(name => name.endsWith('.ts') || name.endsWith('.tsx'));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const source = readFileSync(join(dir, file), 'utf8');
      expect(source).not.toMatch(/Platform\.OS|Platform\.isTV|Platform\.isPad|\bisTV\b|\bisPad\b/);
    }
  });
});
