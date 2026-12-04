import { expect, test } from 'bun:test';

test('the Vega router supplies the route and root state hooks used by shared modals', async () => {
  const source = await Bun.file(new URL('../src/router.tsx', import.meta.url)).text();
  const { exports } = new Bun.Transpiler({ loader: 'tsx' }).scan(source);
  expect(exports).toEqual(expect.arrayContaining(['useRoute', 'useRootNavigationState']));
});
