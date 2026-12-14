import { expect, test } from 'bun:test';
import { assDialogueAtMinimum, type AssDialogueEvent, type AssDialogueStyle } from '../web/engine/universal/subtitles/ass-dialogue';

const dialogue: AssDialogueEvent = { Text: '{\\i1}Dialogue', Style: 0, Effect: '', MarginV: 0 };
const style: AssDialogueStyle = {
  Name: 'Default', FontName: 'Noto Sans', FontSize: 36, ScaleY: 1, Angle: 0, Alignment: 2, MarginV: 18,
};

test('standard ASS dialogue uses at least the selected minimum on the fitted picture', () => {
  expect(assDialogueAtMinimum(dialogue, style, 720, 216, 16)).toBe('{\\fs53.34}{\\i1}Dialogue');
  expect(assDialogueAtMinimum(dialogue, style, 720, 216, 20)).toBe('{\\fs66.67}{\\i1}Dialogue');
  expect(assDialogueAtMinimum(dialogue, style, 720, 216, 0)).toBe(dialogue.Text);
  expect(assDialogueAtMinimum(dialogue, style, 720, 540, 16)).toBe(dialogue.Text);
});

test('ASS positioning and authored sizing keep their original geometry', () => {
  for (const Text of ['{\\pos(40,80)}Sign', '{\\p1}m 0 0 l 20 20', '{\\fs8}Sign', '{\\an5}Sign']) {
    expect(assDialogueAtMinimum({ ...dialogue, Text }, style, 720, 216, 16)).toBe(Text);
  }
});
