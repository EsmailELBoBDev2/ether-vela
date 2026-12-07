import { expect, test } from 'bun:test';
import { fillFieldEditor, fillFieldFrame, splitFieldStyle } from '../src/widgets/common/field-entry-layout';

test('framed entries grow to fill the frame and keep intrinsic sizing in auto-height frames', () => {
  for (const style of [fillFieldFrame, fillFieldEditor]) {
    expect(style).toMatchObject({ flexGrow: 1, flexShrink: 1, alignSelf: 'stretch' });
    expect(style).not.toHaveProperty('flexBasis');
    expect(style).not.toHaveProperty('height');
  }
});

test('an unframed field paints and pads its box once, while the editor measures its text', () => {
  const { box, text } = splitFieldStyle({
    paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, backgroundColor: 'black',
    fontSize: 14, lineHeight: 18, textAlign: 'center',
  });
  expect(box).toEqual({ paddingHorizontal: 14, paddingVertical: 10, borderWidth: 1, backgroundColor: 'black' });
  expect(text).toMatchObject({ fontSize: 14, lineHeight: 18, textAlign: 'center' });
  expect(text).not.toHaveProperty('paddingHorizontal');
  expect(text).not.toHaveProperty('paddingVertical');
});
