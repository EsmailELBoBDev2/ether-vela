import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

test('live publication honors the resume deadline', async () => {
  // The web engine imports the pinned mediabunny source via the test tsconfig.
  const root = fileURLToPath(new URL('../../../', import.meta.url));
  const probe = fileURLToPath(new URL('./fixtures/live-publication.probe.mjs', import.meta.url));
  const result = Bun.spawn([process.execPath, 'test', '--tsconfig-override', 'tsconfig.test.json', probe],
    { cwd: root, stdout: 'ignore', stderr: 'pipe' });
  const output = await new Response(result.stderr).text();
  expect(await result.exited, output).toBe(0);
});
