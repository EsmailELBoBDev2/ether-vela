import { expect, test } from 'bun:test';
import { resolve } from 'node:path';

test('the Metro web transformer lowers dependency resource declarations before Safari parses them', async () => {
  const projectRoot = resolve(import.meta.dir, '..');
  const filename = resolve(projectRoot, '../../node_modules/mediabunny/src/output.ts');
  const source = await Bun.file(filename).text();
  expect(source).toMatch(/\busing lock\s*=/);

  const { transformer } = require('../metro.config.js');
  const { ast } = require(transformer.babelTransformerPath).transform({
    filename,
    src: source,
    options: { projectRoot, platform: 'web', dev: false, enableBabelRCLookup: true },
  });
  const kinds: string[] = [];
  require('@babel/traverse').default(ast, {
    VariableDeclaration({ node }: { node: { kind: string } }) { kinds.push(node.kind); },
  });
  expect(kinds.length).toBeGreaterThan(0);
  expect(kinds).not.toContain('using');
  expect(kinds).not.toContain('await using');
});
