import { expect, test } from 'bun:test';
import { statsCaptionRoom, captionInsets, captionColumns, captionsClear, topCaptionBoundary, moveCaptionInsets } from '../src/widgets/player/caption-area';

const stage = { left: 0, top: 0, right: 1440, bottom: 900 };
const video = { ...stage, top: 45, bottom: 855 };

test('uses the top of the controls and restores the letterboxed video bounds', () => {
  expect(captionInsets(stage, video, Infinity)).toEqual({ left: 0, right: 0, top: 45, bottom: 45 });
  expect(captionInsets(stage, video, 760)).toMatchObject({ bottom: 150 });
  expect(captionInsets(stage, video, 880)).toMatchObject({ bottom: 45 });
});

test('leaves a column beside a side panel or a band above a phone menu', () => {
  const sidePanel = { left: 1080, top: 315, right: 1400, bottom: 805 };
  expect(captionInsets(stage, video, 760, [sidePanel])).toMatchObject({ right: 370, bottom: 150 });

  const phone = { left: 0, top: 0, right: 390, bottom: 844 };
  const portrait = { ...phone, top: 312, bottom: 532 };
  const menu = { left: 16, top: 442, right: 374, bottom: 770 };
  expect(captionInsets(phone, portrait, 750, [menu])).toEqual({ left: 0, right: 0, top: 312, bottom: 412 });
});

test('a phone in landscape leaves enough room beside a compact panel', () => {
  const phone = { left: 0, top: 0, right: 844, bottom: 390 };
  const landscape = { ...phone, left: 75, right: 769 };
  const panel = { left: 508, top: 110, right: 828, bottom: 324 };
  expect(captionInsets(phone, landscape, 290, [panel])).toEqual({ left: 75, right: 346, top: 0, bottom: 110 });
});

test('a tabletop picture stays at rest when the chrome is in the lower pane', () => {
  const picture = { left: 0, top: 24, right: 800, bottom: 390 };
  expect(captionInsets(picture, picture, 530, [{ left: 380, top: 410, right: 700, bottom: 590 }]))
    .toEqual({ left: 0, right: 0, top: 0, bottom: 0 });
});

test('a transition can reverse from its current position without moving past either endpoint', () => {
  const shown = captionInsets(stage, video, 760);
  const hidden = captionInsets(stage, video, Infinity);
  const midway = moveCaptionInsets(hidden, shown, 0.5);
  expect(midway.bottom).toBeGreaterThan(hidden.bottom);
  expect(midway.bottom).toBeLessThan(shown.bottom);
  expect(moveCaptionInsets(midway, hidden, 0)).toEqual(midway);
  expect(moveCaptionInsets(midway, hidden, 1)).toEqual(hidden);
});

test('reserves the scrubber band from the first frame while a side inset can still animate', () => {
  const hidden = captionInsets(stage, video, Infinity);
  const controls = captionInsets(stage, video, 760);
  const panel = { left: 1080, top: 315, right: 1400, bottom: 805 };
  const shown = captionInsets(stage, video, 760, [panel]);
  expect(moveCaptionInsets(hidden, shown, 0, controls.bottom)).toEqual({ ...hidden, bottom: controls.bottom });
  expect(moveCaptionInsets(hidden, shown, 1, controls.bottom)).toEqual(shown);
  expect(moveCaptionInsets(shown, hidden, 0, hidden.bottom)).toEqual(shown);
  expect(moveCaptionInsets(shown, hidden, 1, hidden.bottom)).toEqual(hidden);
});

test('the highest visible bottom obstruction sets the caption floor in Fit and Fill', () => {
  const picture = { left: 0, top: 0, right: 960, bottom: 600 };
  const fit = { ...picture, top: 100, bottom: 500 };
  const controlsTop = 520;
  const castTop = 460;
  for (const video of [picture, fit]) {
    expect(captionInsets(picture, video, controlsTop, [], castTop).bottom).toBe(150);
  }
  expect(captionInsets(picture, picture, controlsTop).bottom).toBe(90);
  expect(captionInsets(picture, fit, controlsTop).bottom).toBe(100);
  expect(captionInsets(picture, picture, controlsTop, [], 550).bottom).toBe(90);
});

test('the measured title band clears the picture independently of the bottom bar', () => {
  expect(captionInsets(stage, video, 760, [], Infinity, topCaptionBoundary(73, 40)).top).toBe(45);
  const shown = captionInsets(stage, video, 760, [], Infinity, topCaptionBoundary(143, 40));
  const hidden = captionInsets(stage, video, Infinity);
  expect(shown).toMatchObject({ top: 113, bottom: 150 });
  expect(moveCaptionInsets(shown, hidden, 0.5)).toMatchObject({
    top: 53.5,
    bottom: 58.125,
  });
});

test('stats yield when the visible picture offers neither a side column nor two lines of dialogue', () => {
  const phone = { left: 0, top: 0, right: 844, bottom: 390 };
  const landscape = { ...phone, left: 75, right: 769 };
  const stats = { left: 40, top: 108, right: 246, bottom: 210 };
  const room = (right: number, controls: number) => statsCaptionRoom(phone, landscape, controls, { ...stats, right }, 96, 23);
  expect(room(246, 258)).toMatchObject({ left: 256, right: 75 });
  expect(room(510, 258)).toBeNull();
  expect(room(510, 320)).toMatchObject({ top: 220, bottom: 80 });
});

test('authored bitmap and styled captions get the band below the stats or the stats yield, never a column', () => {
  const phone = { left: 0, top: 0, right: 844, bottom: 390 };
  const landscape = { ...phone, left: 75, right: 769 };
  const stats = { left: 40, top: 108, right: 246, bottom: 210 };
  const room = (controls: number) => statsCaptionRoom(phone, landscape, controls, stats, 96, 23, undefined, false);
  expect(room(258)).toBeNull();
  expect(room(320)).toEqual({ left: 75, right: 75, top: 220, bottom: 80 });
});

test('only plain text tracks reflow into a column', () => {
  expect(captionColumns({ codec: 'webvtt', delivery: { kind: 'external', format: 'webvtt' } })).toBe(true);
  expect(captionColumns({ codec: 'subrip', delivery: { kind: 'embedded' } })).toBe(true);
  expect(captionColumns({ codec: 'mov_text' })).toBe(true);
  expect(captionColumns({ codec: 'pgs', delivery: { kind: 'external', format: 'pgs' } })).toBe(false);
  expect(captionColumns({ codec: 'hdmv_pgs_subtitle', delivery: { kind: 'embedded' } })).toBe(false);
  expect(captionColumns({ codec: 'dvd_subtitle' })).toBe(false);
  expect(captionColumns({ codec: 'ass', delivery: { kind: 'external', format: 'ass' } })).toBe(false);
  expect(captionColumns({ codec: 'ssa' })).toBe(false);
  expect(captionColumns({ codec: '' })).toBe(false);
  expect(captionColumns(undefined)).toBe(false);
});

for (const [width, height] of [[1440, 900], [1920, 1080], [960, 540]] as const) {
  test(`stats preserve the full caption band at ${width}x${height}`, () => {
    const picture = { left: 0, top: 0, right: width, bottom: height };
    const stats = { left: 40, top: 108, right: 300, bottom: 230 };
    expect(statsCaptionRoom(picture, picture, Infinity, stats, undefined, height * 0.06))
      .toEqual({ left: 0, right: 0, top: 240, bottom: 0 });
  });
}

test('captions are clear of the card only once their area no longer meets it', () => {
  const phone = { left: 0, top: 0, right: 844, bottom: 390 };
  const card = { left: 40, top: 108, right: 246, bottom: 210 };
  expect(captionsClear(null, phone, card)).toBe(false);
  expect(captionsClear({ left: 75, right: 75, top: 110, bottom: 80 }, phone, card)).toBe(false);
  expect(captionsClear({ left: 75, right: 75, top: 220, bottom: 80 }, phone, card)).toBe(true);
  expect(captionsClear({ left: 256, right: 75, top: 0, bottom: 80 }, phone, card)).toBe(true);
  expect(captionsClear({ left: 75, right: 75, top: 0, bottom: 290 }, phone, card)).toBe(true);
});

test('an authored cue is clear of the card only above or below it, never beside it', () => {
  const phone = { left: 0, top: 0, right: 844, bottom: 390 };
  const card = { left: 40, top: 108, right: 246, bottom: 210 };
  const column = { left: 256, right: 75, top: 0, bottom: 80 };
  expect(captionsClear(column, phone, card, true)).toBe(true);
  expect(captionsClear(column, phone, card, false)).toBe(false);
  expect(captionsClear({ left: 75, right: 75, top: 220, bottom: 80 }, phone, card, false)).toBe(true);
});
