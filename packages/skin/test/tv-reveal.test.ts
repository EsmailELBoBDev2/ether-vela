import { expect, test } from 'bun:test';
import { setTvHostFacts } from '../src/tv-focus';
import { noteTopBar, revealer } from '../src/tv-reveal';

test('a late layout measurement cannot scroll back to an earlier focus target', () => {
  setTvHostFacts({ tvFocus: 'guided', tvKeyboard: false });
  noteTopBar(40, true);
  try {
    type Measure = (x: number, y: number, width: number, height: number) => void;
    const measurements: Measure[] = [];
    const target = () => ({
      focus() {},
      measureLayout(_content: unknown, measure: Measure) { measurements.push(measure); },
    });
    const commands: number[] = [];
    const content = {};
    const scroll = { current: { getInnerViewRef: () => content, scrollTo: ({ y }: { y: number }) => commands.push(y) } };
    const reveal = revealer(scroll, { current: 250 }, 540);

    reveal(target());
    reveal(target());
    measurements[1](0, 280, 100, 40);
    measurements[0](0, 100, 100, 40);

    expect(commands).toEqual([224]);
  } finally {
    noteTopBar(0, true);
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});
