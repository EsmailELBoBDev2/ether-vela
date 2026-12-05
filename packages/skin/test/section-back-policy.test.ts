import { expect, test } from 'bun:test';
import { sectionBackTarget } from '../src/section-back-policy';

const content = { active: true, contentFocused: true, current: 'card', tab: undefined as string | undefined, navigation: 'Movies' };

test('Back from deep library content picks the selected tab, including server-defined tabs', () => {
  for (const tab of ['Recommendations', 'Library', 'Collections', 'People']) {
    expect(sectionBackTarget({ ...content, tab })).toBe(tab);
  }
});

test('Back from content with no tab row picks the current shell destination', () => {
  for (const navigation of ['Home', 'Live TV', 'Music', 'More']) {
    expect(sectionBackTarget({ ...content, navigation })).toBe(navigation);
  }
});

test('Back passes through from a header target, outside content, or on a covered page', () => {
  expect(sectionBackTarget({ ...content, tab: 'Library', current: 'Library' })).toBeUndefined();
  expect(sectionBackTarget({ ...content, current: 'Movies' })).toBeUndefined();
  expect(sectionBackTarget({ ...content, contentFocused: false })).toBeUndefined();
  expect(sectionBackTarget({ ...content, active: false })).toBeUndefined();
});

test('Back passes through when there is no mounted destination', () => {
  expect(sectionBackTarget({ ...content, navigation: undefined })).toBeUndefined();
});
