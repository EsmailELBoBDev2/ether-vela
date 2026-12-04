import { expect, test } from 'bun:test';
import { accessor, type Env } from '../src/vocabulary';

test('short title layouts depend on height at desktop and phone widths', () => {
  const compact = accessor('env.compactTitle')!;
  for (const width of [390, 810, 1440, 1920]) {
    expect(compact({ index: 0 }, { width, height: 600 } as Env)).toBe('true');
    expect(compact({ index: 0 }, { width, height: 720 } as Env)).toBe('true');
    expect(compact({ index: 0 }, { width, height: 721 } as Env)).toBe('false');
    expect(compact({ index: 0 }, { width, height: 844 } as Env)).toBe('false');
  }
  expect(compact({ index: 0 }, { width: 810 } as Env)).toBe('false');
});
