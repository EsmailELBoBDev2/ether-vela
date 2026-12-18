import { afterEach, expect, test } from 'bun:test';
import { Catalogue } from '../src/store/catalogue';
import { StateBox } from '../src/store/state';
import type { VelaState } from '../src/store';
import type { Session } from '../src/store/session';

const real = globalThis.setTimeout;
afterEach(() => { globalThis.setTimeout = real; });

test('the catalogue default scheduler calls setTimeout unbound, as browsers require', () => {
  // Browsers throw "Illegal invocation" when setTimeout is called as a method of another object;
  // that broke bounded watch writes (Continue Watching removal) on web.
  globalThis.setTimeout = function (this: unknown, ...args: Parameters<typeof setTimeout>) {
    if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
    return real(...args);
  } as typeof setTimeout;
  const session = { epoch: 0, onReset() {} } as unknown as Session;
  const catalogue = new Catalogue(new StateBox({ titles: {}, related: {} } as unknown as VelaState), session, () => 640);
  const schedule = (catalogue as unknown as { schedule: (fn: () => void, ms: number) => ReturnType<typeof setTimeout> }).schedule;
  let timer: ReturnType<typeof setTimeout> | undefined;
  expect(() => { timer = (catalogue as unknown as { schedule: typeof schedule }).schedule(() => {}, 60_000); }).not.toThrow();
  clearTimeout(timer);
});
