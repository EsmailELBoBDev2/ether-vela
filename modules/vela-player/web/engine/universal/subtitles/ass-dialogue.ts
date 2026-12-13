export interface AssDialogueStyle {
  Name: string;
  FontName: string;
  FontSize: number;
  ScaleY: number;
  Angle: number;
  Alignment: number;
  MarginV: number;
}

export interface AssDialogueEvent {
  Text: string;
  Style: number;
  Effect: string;
  MarginV: number;
}

/** Keep authored positioning, drawings and animated or custom sizing intact. */
export function assDialogueAtMinimum(
  event: AssDialogueEvent, style: AssDialogueStyle | undefined, scriptHeight: number,
  frameHeight: number, minimum: number,
): string {
  if (!minimum || !style || !style.FontSize || !style.ScaleY || style.Angle
      || style.FontName.startsWith('@') || event.Effect?.trim() || event.MarginV
      || style.MarginV > scriptHeight / 3 || ![0, 4].includes(style.Alignment & 12)
      || !/^(?:[^{}]|\{(?:\\(?:[bius][01]|an[123789]))*\})*$/.test(event.Text)) return event.Text;
  const size = Math.ceil(100 * minimum * scriptHeight / (frameHeight * style.ScaleY)) / 100;
  return size > style.FontSize ? `{\\fs${size}}${event.Text}` : event.Text;
}
