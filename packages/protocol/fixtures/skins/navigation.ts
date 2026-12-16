import type { BoxNode, Condition, RepeatNode, Style } from '../../skin';

export const desktop = { test: 'env.width', is: 'gt', value: '979' } as const;
export const section = (value: string): Condition => ({ test: 'env.section', is: 'eq', value });

// Keep the route marker when pointer hover or keyboard focus moves elsewhere.
export function currentDestination(condition: Condition, style: Style): Pick<BoxNode, 'states' | 'a11y' | 'controlStates'> {
  const when = [condition];
  return {
    controlStates: false,
    a11y: { current: when, selected: when },
    states: [{ when, style, hover: style, focus: { ...style, outline: '3px solid $ui.ink', 'outline-offset': '2px' } }],
  };
}

// Keep an overflow destination visible after its menu closes.
export function pinnedDestinations(limit: number, repeat: RepeatNode): RepeatNode[] {
  return [
    { ...repeat, limit },
    { ...repeat, when: [...repeat.when ?? [], { test: 'index.label', is: 'gt', value: String(limit) }, { test: 'dest.on' }] },
  ];
}
