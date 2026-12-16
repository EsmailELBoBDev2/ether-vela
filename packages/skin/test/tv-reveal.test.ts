import { expect, test } from 'bun:test';
import { setTvHostFacts } from '../src/tv-focus';
import { homeFocus, leaveHomeCard, noteTopBar, revealer } from '../src/tv-reveal';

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
    const commands: (number | 'animation')[] = [];
    const content = {};
    const scroll = { current: { getInnerViewRef: () => content, scrollTo: ({ y }: { y: number }) => commands.push(y) } };
    const reveal = revealer(scroll, { current: 250 }, 540, () => commands.push('animation'));

    reveal(target());
    reveal(target());
    measurements[1](0, 280, 100, 40);
    measurements[0](0, 100, 100, 40);

    expect(commands).toEqual(['animation', 224]);
    reveal(target(), false, false);
    measurements[2](0, 100, 100, 40);
    expect(commands).toEqual(['animation', 224, 44]);
  } finally {
    noteTopBar(0, true);
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});

test('a Home card shares its layout read with the route reveal', () => {
  setTvHostFacts({ tvFocus: 'guided', tvKeyboard: false });
  noteTopBar(40, true);
  try {
    const content = {};
    const reads: unknown[] = [];
    const commands: number[] = [];
    const scroll = { current: { getInnerViewRef: () => content, scrollTo: ({ y }: { y: number }) => commands.push(y) } };
    const offset = { current: 250 };
    const target = {
      focus() {},
      measureLayout(parent: unknown, complete: (x: number, y: number, width: number, height: number) => void) {
        reads.push(parent);
        complete(0, 280, 100, 40);
      },
    };
    homeFocus(scroll, offset).focus('row', 'card', target, revealer(scroll, offset, 540));
    expect(reads).toEqual([content]);
    expect(commands).toEqual([224]);
  } finally {
    leaveHomeCard();
    noteTopBar(0, true);
    setTvHostFacts({ tvFocus: 'none', tvKeyboard: false });
  }
});
