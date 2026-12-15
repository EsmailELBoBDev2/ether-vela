import type { Node, Style } from './skin';

export function networkTile(look?: { hover: Style; focus: Style; nameFocus: Style }): Node {
  return {
    type: 'box', group: true, press: { action: 'select', arg: '{card.kindId}' },
    label: '{card.label}', testId: 'title-{card.id}',
    style: { display: 'flex', 'flex-direction': 'column', gap: '8px', width: 'clamp(154px, 9vw, 196px)', 'flex-shrink': '0' },
    small: { width: '132px' },
    children: [
      { type: 'widget', widget: 'observe', params: { receipt: '{card.receipt}' } },
      {
        type: 'box', testId: 'network-art-{card.id}',
        style: {
          position: 'relative', width: '100%', 'aspect-ratio': '16 / 9',
          'border-radius': '$ui.radiusCard', 'background-color': '$ui.raised',
          border: '1px solid $ui.glassEdge',
        },
        states: [{ when: [{ test: 'card.accent' }], style: { 'background-color': '{card.accent}' } }],
        groupHover: look?.hover ?? { translate: '0px -3px', 'box-shadow': '0px 0px 0px 2px $ui.glassEdgeStrong' },
        groupFocus: look?.focus ?? { translate: '0px -3px', 'box-shadow': '0px 0px 0px 3px $ui.ink' },
        children: [{
          type: 'image', when: [{ test: 'card.logo' }], src: '{card.logo}', alt: '',
          style: { position: 'absolute', top: '12%', left: '9%', width: '82%', height: '76%', 'object-fit': 'contain' },
        }],
      },
      { type: 'text', text: '{card.name}', style: { color: '$ui.ink', 'font-size': '14px', 'font-weight': '600', 'line-clamp': '1' },
        groupFocus: look?.nameFocus },
      { type: 'text', when: [{ test: 'card.facts' }], text: '{card.facts}', style: { color: '$ui.inkSecondary', 'font-size': '12px' } },
    ],
  };
}
