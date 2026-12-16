import type { Node, Style } from './skin';

export function networkTile(look?: { hover: Style; focus: Style; nameFocus: Style }): Node {
  const wordmark: Node = {
    type: 'text', text: '{card.name}', testId: 'network-name-{card.id}',
    when: [{ test: 'card.networkIcon', not: true }],
    style: { color: '{card.networkInk}', 'text-align': 'center', 'font-size': 'clamp(20px, 1.4vw, 28px)',
      'font-weight': '800', 'letter-spacing': '-0.4px', 'line-height': '1.05',
      'max-width': '100%', 'white-space': 'nowrap', 'line-clamp': '1', 'text-overflow': 'ellipsis' },
  };
  return {
    type: 'box', group: true, press: { action: 'select', arg: '{card.kindId}' },
    label: '{card.label}', testId: 'title-{card.id}',
    style: { display: 'flex', 'flex-direction': 'column', gap: '8px', width: 'clamp(154px, 11.25vw, 245px)', 'flex-shrink': '0' },
    small: { width: '132px' },
    children: [
      { type: 'widget', widget: 'observe', params: { receipt: '{card.receipt}' } },
      {
        type: 'box', testId: 'network-art-{card.id}',
        style: {
          position: 'relative', width: '100%', 'aspect-ratio': '16 / 9',
          'border-radius': '$ui.radiusCard', 'background-color': '#171b23',
          border: '1px solid $ui.glassEdge',
        },
        states: [{ when: [{ test: 'card.networkSurface' }], style: { 'background-color': '{card.networkSurface}' } }],
        groupHover: look?.hover ?? { translate: '0px -3px', 'box-shadow': '0px 0px 0px 2px $ui.glassEdgeStrong' },
        groupFocus: look?.focus ?? { translate: '0px -3px', 'box-shadow': '0px 0px 0px 3px $ui.ink' },
        children: [
          { type: 'image', src: '{card.logo}', alt: '', fallback: wordmark,
            style: { position: 'absolute', top: '15%', left: '16%', width: '68%', height: '70%', 'object-fit': 'contain',
              'align-items': 'center', 'justify-content': 'center' },
            states: [{ when: [{ test: 'card.networkIcon' }], style: { top: '18%', height: '64%' } }] },
        ],
      },
      { type: 'text', text: '{card.name}', when: [{ test: 'card.networkIcon' }],
        style: { color: '$ui.ink', 'font-size': '14px', 'font-weight': '600', 'line-clamp': '1' },
        groupFocus: look?.nameFocus },
      { type: 'text', when: [{ test: 'card.facts' }], text: '{card.facts}', style: { color: '$ui.inkSecondary', 'font-size': '12px' } },
    ],
  };
}
