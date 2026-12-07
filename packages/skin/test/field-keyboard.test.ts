import { expect, test } from 'bun:test';
import { fieldKeyboardKind } from '../src/widgets/common/field-keyboard';

test('the fallback selects the layout matching the editor', () => {
  expect(fieldKeyboardKind({ secureTextEntry: true, returnKeyType: 'search' })).toBe('password');
  expect(fieldKeyboardKind({ inputMode: 'url' })).toBe('url');
  expect(fieldKeyboardKind({ keyboardType: 'url' })).toBe('url');
  expect(fieldKeyboardKind({ returnKeyType: 'search' })).toBe('search');
  expect(fieldKeyboardKind({ inputMode: 'search' })).toBe('search');
  expect(fieldKeyboardKind({})).toBe('username');
});
