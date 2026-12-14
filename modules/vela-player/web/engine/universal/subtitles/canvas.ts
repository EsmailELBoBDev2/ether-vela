import { subtitleSizeFactor } from './preferences';
import { captionDisplacement } from './caption-placement';
import type { PGSDisplay, PGSBitmap } from './pgs';
import type { SubtitlePreferences } from './types';
import type { SubtitleTextCue, SubtitleTextRun, SubtitleTextStyle } from './text';
interface CaptionBox {
  x: number;
  y: number;
  width: number;
  height: number;
}
export interface SubtitleViewport extends CaptionBox {
  pictureHeight: number;
  textMinimum?: number;
  authored?: CaptionBox;
  picture?: CaptionBox;
}
const bitmapCanvases = new WeakMap<PGSBitmap, HTMLCanvasElement>();
export function paintPGS(context: CanvasRenderingContext2D, display: PGSDisplay, viewport: SubtitleViewport) {
  const picture = viewport.authored ?? viewport;
  const scale = Math.min(picture.width / display.width, picture.height / display.height);
  const x = picture.x + (picture.width - display.width * scale) / 2;
  const y = picture.y + (picture.height - display.height * scale) / 2;
  const floor = Math.min(picture.y + picture.height, viewport.y + viewport.height);
  const frames = display.bitmaps.map(bitmap => {
    const crop = bitmap.crop ?? { x: 0, y: 0, width: bitmap.width, height: bitmap.height };
    return { bitmap, crop, top: y + bitmap.y * scale, left: x + bitmap.x * scale };
  });
  const isTop = (top: number, height: number) => top + height / 2 < picture.y + picture.height / 2;
  const bottomFrames = frames.filter(frame => !isTop(frame.top, frame.crop.height * scale));
  const bottom = bottomFrames.reduce((edge, frame) => Math.max(edge, frame.top + frame.crop.height * scale), floor);
  const lift = bottomFrames.reduce((distance, frame) => Math.min(distance, Math.max(0, frame.top - picture.y)), bottom - floor);
  context.save();
  context.beginPath();
  context.rect(picture.x, picture.y, picture.width, Math.max(0, floor - picture.y));
  context.clip();
  for (const { bitmap, crop, top, left } of frames) {
    let canvas = bitmapCanvases.get(bitmap);
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const writer = canvas.getContext('2d');
      if (!writer) throw new Error('Subtitle bitmap canvas unavailable');
      writer.putImageData(new ImageData(bitmap.rgba.slice(), bitmap.width, bitmap.height), 0, 0);
      bitmapCanvases.set(bitmap, canvas);
    }
    context.drawImage(
      canvas,
      crop.x,
      crop.y,
      crop.width,
      crop.height,
      left,
      isTop(top, crop.height * scale)
        ? top + captionDisplacement('top', top, top + crop.height * scale, picture, viewport)
        : top - lift,
      crop.width * scale,
      crop.height * scale,
    );
  }
  context.restore();
}
interface Token {
  text: string;
  style: SubtitleTextStyle;
  width: number;
}
export function paintText(
  context: CanvasRenderingContext2D,
  cues: readonly SubtitleTextCue[],
  preferences: SubtitlePreferences,
  viewport: SubtitleViewport,
) {
  if (viewport.width < 8 || viewport.height < 8) return;
  const factor = subtitleSizeFactor[preferences.subtitleSize];
  const preferredSize = Math.max(12, viewport.pictureHeight * 0.058, viewport.textMinimum ?? 0) * factor;
  let size = preferredSize;
  const font = (style: SubtitleTextStyle) =>
    `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${size}px "Noto Sans", sans-serif`;
  const wrap = (runs: readonly SubtitleTextRun[], width: number) => {
    const lines: Token[][] = [[]];
    let used = 0;
    for (const run of runs)
      for (const token of run.text.match(/\n|[^\S\n]+|\S+/g) ?? []) {
        if (token === '\n') {
          lines.push([]);
          used = 0;
          continue;
        }
        context.font = font(run.style);
        const measured = context.measureText(token).width;
        if (used && used + measured > width) {
          lines.push([]);
          used = 0;
        }
        if (measured <= width) {
          if (!used && !token.trim()) continue;
          lines.at(-1)!.push({ text: token, style: run.style, width: measured });
          used += measured;
        } else
          for (const letter of token) {
            const w = context.measureText(letter).width;
            if (used && used + w > width) {
              lines.push([]);
              used = 0;
            }
            lines.at(-1)!.push({ text: letter, style: run.style, width: w });
            used += w;
          }
        if (lines.length > 100) throw new Error('Subtitle layout exceeds line bound');
      }
    return lines;
  };
  context.save();
  context.beginPath();
  const picture = viewport.picture ?? viewport;
  context.rect(viewport.x, picture.y, viewport.width, picture.height);
  context.clip();
  context.textBaseline = 'top';
  context.textAlign = 'left';
  let stack = 0;
  const margin = picture.height * (preferences.subtitlePosition === 'raised' ? 0.16 : 0.06);
  for (const cue of cues) {
    size = preferredSize;
    let lineHeight = size * 1.25;
    let padding = size * 0.24;
    const layout = () => wrap(cue.runs, Math.max(1, Math.min(
      viewport.width * (cue.size ?? 0.9), viewport.width - padding * 2,
    )));
    let lines = layout();
    const available = Math.max(1, picture.height - margin - stack);
    while ((lines.length * lineHeight + 2 * padding > available || padding * 2 + size > viewport.width) && size > 4) {
      size *= 0.85;
      lineHeight = size * 1.25;
      padding = size * 0.24;
      lines = layout();
    }
    const height = lines.length * lineHeight;
    const anchor = viewport.x +
      (cue.position ?? (cue.align === 'left' ? 0.05 : cue.align === 'right' ? 0.95 : 0.5)) * viewport.width;
    const desiredY = cue.line === undefined
      ? picture.y + picture.height - margin - height - stack
      : picture.y + cue.line * picture.height;
    let y = Math.max(picture.y + padding, Math.min(picture.y + picture.height - height - padding, desiredY));
    const anchorEdge = cue.line === undefined || cue.line > 0.5 ? 'bottom' : 'top';
    y += captionDisplacement(anchorEdge, y - padding, y + height + padding, picture, viewport);
    if (cue.line === undefined) stack += height + padding;
    for (const line of lines) {
      const width = line.reduce((sum, token) => sum + token.width, 0);
      let x = cue.align === 'left' ? anchor : cue.align === 'right' ? anchor - width : anchor - width / 2;
      x = Math.max(viewport.x + padding, Math.min(viewport.x + viewport.width - width - padding, x));
      if (preferences.subtitleBackground === 'box') {
        context.fillStyle = 'rgba(0,0,0,0.72)';
        context.fillRect(x - padding, y - padding, width + padding * 2, lineHeight + padding);
      }
      for (const token of line) {
        context.font = font(token.style);
        context.fillStyle =
          preferences.subtitleColor === 'yellow' ? '#ffff00' : (token.style.color ?? '#ffffff');
        if (preferences.subtitleBackground === 'shadow') {
          context.strokeStyle = '#000';
          context.lineWidth = Math.max(1, size * 0.12);
          context.lineJoin = 'round';
          context.strokeText(token.text, x, y);
        }
        context.fillText(token.text, x, y);
        if (token.style.underline) {
          context.fillRect(x, y + size * 1.05, token.width, Math.max(1, size * 0.06));
        }
        x += token.width;
      }
      y += lineHeight;
    }
  }
  context.restore();
}
