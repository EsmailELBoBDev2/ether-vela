import { msg, recordingMarkLabel, type GuideChannel, type GuideProgramme, type RecordingMark } from '@vela/core';
import type { StyleProp, ViewStyle } from 'react-native';
import type { GuideLook } from './look';
import { guideAccessibilityLabel } from './focus-selection';
export interface RowDrawing {
  channelId: string; originX: number; width: number; height: number; radius: number;
  colours: { background: string; surface: string; cell: string; live: string; liveEdge: string; edge: string; fill: string; accent: string; ink: string; secondary: string };
  font: string; boldFont: string; titleSize: number; detailSize: number;
  cells: { android?: { title: string; label: string; replay: boolean; recording?: RecordingMark; dimTone: boolean };
    id: string; x: number; width: number; airing: boolean; elapsed: number; title: string; detail: string; tone: string; label: string;
    ended?: boolean; replay?: boolean; recording?: RecordingMark }[];
}
export interface GuideRowDrawingProps {
  drawing: RowDrawing;
  selected: string;
  onFocusProgramme?(event: { nativeEvent: { id: string } }): void;
  onPressProgramme?(event: { nativeEvent: { id: string } }): void;
  style?: StyleProp<ViewStyle>;
}

/** Only the visible time window plus a margin crosses the native drawing boundary. */
export function rowDrawing(channel: GuideChannel, programmes: GuideProgramme[], scale: number, height: number,
  window: { from: number; to: number }, now: number, look: GuideLook, small: boolean,
  marks?: ReadonlyMap<string, RecordingMark>, android = false, touch = false, includeGeneralAccessibilityLabel = true): RowDrawing {
  const originX = Math.max(0, window.from) * scale;
  return { channelId: channel.id, originX, width: Math.max(1, window.to * scale - originX), height, radius: look.radiusCell,
    colours: { background: look.page, surface: look.ui.raised, cell: look.cell, live: look.live, liveEdge: look.liveEdge, edge: look.hairline, fill: look.liveFill, accent: look.programmeLiveInk, ink: look.programmeInk, secondary: look.programmeSecondary },
    font: String(look.font(600).fontFamily ?? ''), boldFont: String(look.font(680).fontFamily ?? ''), titleSize: (small ? 13 : 14) * (touch ? 1 : 1.3), detailSize: 12 * (touch ? 1 : 1.3),
    // A past programme the archive still holds draws like a playable one, its title behind a replay mark;
    // one this viewer is recording, behind a record dot (hollow in conflict).
    cells: programmes.map(p => {
      const recording = p.ended ? undefined : marks?.get(p.id);
      return { id: p.id, x: p.at * scale + 2 - originX, width: Math.max(2, p.span * scale - 4), airing: p.airing,
      ...(android && { android: { title: p.span >= 10 ? p.name : '', label: guideAccessibilityLabel(channel, p),
        replay: p.replay === 'catchUp', recording, dimTone: p.ended && p.replay !== 'catchUp' } }),
      elapsed: p.airing ? Math.max(0, Math.min(p.span * scale - 4, (now - p.at) * scale)) : 0,
      ...(touch ? { ended: p.ended && p.replay !== 'catchUp', replay: p.replay === 'catchUp', recording } : {}),
      title: p.span >= 10 ? touch ? p.name : `${recording ? (recording === 'conflict' ? '\u25CB ' : '\u25CF ') : ''}${p.replay === 'catchUp' ? `\u21BA ${p.name}` : p.name}` : '', detail: p.span * scale > 110 ? [p.airing ? p.remainingLabel : msg('ui.startEnd', { start: p.startLabel, end: p.endLabel }), p.episode].filter(Boolean).join(' · ') : '',
      tone: p.tone >= 0 && p.span * scale > 24 ? look.tone(p.tone) : '',
      label: includeGeneralAccessibilityLabel ? msg('ui.programmeStartToEndChannelProgrammeDetails', { programme: p.name, channel: channel.name, start: p.startLabel, end: p.endLabel })
        + (p.replay === 'catchUp' ? `, ${msg('catchUp.replayable')}` : '') + (recording ? `, ${recordingMarkLabel(recording)}` : '') : '' };
    }) };
}
