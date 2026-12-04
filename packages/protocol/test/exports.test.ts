import { expect, test } from 'bun:test';
import { SCREEN_LIMITS } from '@vela/protocol';
import { SCREEN_LIMITS as subpathLimits } from '@vela/protocol/screen';
import paging from '@vela/protocol/fixtures/screens/paging/index.json';

test('the package barrel, source subpaths and nested JSON fixtures resolve', () => {
  expect(SCREEN_LIMITS).toBe(subpathLimits);
  expect(paging.screen).toBe('directory');
});
