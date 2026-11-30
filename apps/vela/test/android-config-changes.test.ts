import { expect, test } from 'bun:test';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withConfigChanges } = require('../plugins/android-config-changes.js') as { withConfigChanges(value?: string, changes?: string[]): string };

test('adds display and input changes to the activity, keeping what is there', () => {
  expect(withConfigChanges('keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode'))
    .toBe('keyboard|keyboardHidden|orientation|screenSize|screenLayout|uiMode|navigation|colorMode|density|fontScale');
  expect(withConfigChanges(undefined)).toBe('navigation|colorMode|density|keyboard|keyboardHidden|uiMode|fontScale');
});

test('is idempotent, and leaves locale to relaunch the activity', () => {
  const once = withConfigChanges('orientation|navigation');
  expect(once).toBe('orientation|navigation|colorMode|density|keyboard|keyboardHidden|uiMode|fontScale');
  expect(withConfigChanges(once)).toBe(once);
  expect(once).not.toContain('locale');
});
