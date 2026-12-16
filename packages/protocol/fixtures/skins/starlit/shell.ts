import { currentDestination, pinnedDestinations, section, desktop } from '../navigation';
import type { BoxNode, Node, Style } from '../../../skin';
import { kindGlyphs } from '../jellytwin/look';

const row: Style = { display: 'flex', 'flex-direction': 'row', 'align-items': 'center' };
const column: Style = { display: 'flex', 'flex-direction': 'column' };
const focus: Style = { outline: '3px solid $ui.ink', 'background-color': '$ui.controlHover' };
const hit: Style = {
  ...column, 'align-items': 'center', 'justify-content': 'center', 'flex-shrink': '0', gap: '3px',
  height: '46px', 'min-width': '44px', 'border-radius': '12px',
};
const active = { 'background-color': '$ui.ink', color: '$ui.inkInverse' };
const hover = { 'background-color': '$ui.control' };
const tab = (symbol: string, label: string, press: BoxNode['press'], order: number): BoxNode => ({
  ...(press && ['home', 'live', 'search'].includes(press.action)
    ? currentDestination(section(press.action), active)
    : {}),
  type: 'box', label, press, style: hit, focus, hover, above: { 980: { order: String(order) } },
  children: [
    { type: 'icon', symbol, style: { width: '22px', height: '22px' } },
    { type: 'text', text: label, style: { 'font-size': '11px', 'line-clamp': '1' }, above: { 980: { display: 'none' } } },
  ],
});
const menu = [{ test: 'env.viewer' }, { test: 'flag:menu' }];
const more = [{ test: 'env.viewer' }, { test: 'flag:more' }];
const dismiss: Style = { position: 'absolute', inset: '0px', 'z-index': '25', 'background-color': '$ui.scrim' };
const panel: Style = {
  ...column, position: 'absolute', bottom: 'calc(64px + env(safe-area-inset-bottom))', right: '4vw',
  'max-height': 'calc(100vh - 88px - env(safe-area-inset-top) - env(safe-area-inset-bottom))',
  'overflow-y': 'auto', 'z-index': '30', width: '270px', padding: '20px', gap: '12px',
  'border-radius': '12px', 'background-color': '$ui.popover',
};
const besideRail: Style = { left: '86px', right: 'auto', bottom: 'auto', top: '8vh' };

// Media takes precedence over a server's generic movie or show library kind.
const mediaPaths = {
  music: 'M9 4L21 2V16A4 4 0 1 1 19 12.54V6L11 7.34V18A4 4 0 1 1 9 14.54Z',
  audiobook: 'M2 12A10 10 0 0 1 22 12V20H16V12H20A8 8 0 0 0 4 12H8V20H2Z',
  book: 'M2 4Q7 3 11 5V21Q7 19 2 20ZM22 4Q17 3 13 5V21Q17 19 22 20Z',
  podcast: 'M9 5A3 3 0 0 1 15 5V11A3 3 0 0 1 9 11ZM5 10H7V11A5 5 0 0 0 17 11V10H19V11A7 7 0 0 1 13 18V22H11V18A7 7 0 0 1 5 11Z',
  photo: 'M2 3H22V21H2ZM4 5V19H20V5ZM5 17L9 12L12 15L16 10L19 17ZM10 9A2 2 0 1 1 6 9A2 2 0 1 1 10 9Z',
};
export function destinationIcons(size: number): Node[] {
  const fallback = Object.keys(mediaPaths).map(value => ({ test: 'dest.media', is: 'ne' as const, value }));
  return [
    ...Object.entries(mediaPaths).map(([value, path]): Node => ({
      type: 'icon', paths: [path], viewBox: '0 0 24 24', fillRule: 'evenodd',
      when: [{ test: 'dest.media', is: 'eq', value }],
      style: { width: `${size}px`, height: `${size}px` },
    })),
    ...kindGlyphs('dest.kind', size).map(node => ({ ...node, when: [...fallback, ...node.when ?? []] })),
  ];
}

const navigation: BoxNode = {
  type: 'box', role: 'navigation', when: [{ test: 'env.viewer' }],
  style: { ...row, 'justify-content': 'space-around', padding: '6px 2vw',
    'padding-bottom': 'calc(6px + env(safe-area-inset-bottom))', 'background-color': '$ui.page' },
  above: { 980: { ...column, width: '84px', padding: '8px', gap: 'clamp(4px, 1.4vh, 18px)',
    'justify-content': 'center' } },
  focusWithin: true, focus: { 'background-color': '$ui.raised' },
  children: [
    { type: 'image', src: 'assets/brand/vela-symbol.svg', alt: '', when: [desktop],
      style: { width: '28px', height: '28px', 'object-fit': 'contain', order: '0' } },
    tab('home', '{t:ui.home}', { action: 'home' }, 3),
    { ...tab('radio', '{t:ui.live}', { action: 'live' }, 4), when: [{ test: 'nav.showLive' }] },
    tab('search', '{t:ui.search}', { action: 'search' }, 2),
    ...pinnedDestinations(2, { type: 'repeat', over: 'nav.destinations', style: { order: '5' }, when: [desktop, { test: 'dest.kind', is: 'ne', value: 'live' }],
      item: {
        type: 'box', group: true, press: { action: 'library', arg: '{dest.id}' }, label: '{dest.name}',
        style: { ...hit, order: '5', width: '64px' }, focus, hover,
        ...currentDestination({ test: 'dest.on' }, active),
        children: [
          ...destinationIcons(22),
          { type: 'text', text: '{dest.name}', style: { display: 'none', 'font-size': '11px', 'line-clamp': '1' },
            groupHover: { display: 'flex' }, groupFocus: { display: 'flex' } },
        ],
      } }),
    { ...tab('grid', '{t:ui.moreNav}', { action: 'only', arg: 'more', focus: 'vela-more-menu' }, 6),
      id: 'vela-more-trigger', when: [{ test: 'env.libraryCount', is: 'gt', value: '0' }] },
    {
      ...tab('person', '{t:ui.profileAndAppearance}', { action: 'toggle', arg: 'menu' }, 1),
      testId: 'profile-menu', id: 'profile-menu-trigger',
      children: [
        { type: 'text', text: '{env.viewerInitial}', style: { ...row, width: '24px', height: '24px', 'justify-content': 'center',
          'border-radius': '18px', 'font-size': '14px', 'font-weight': '700', 'background-color': '$ui.raised' },
          above: { 980: { width: '36px', height: '36px' } } },
        { type: 'text', text: '{s:profile}', style: { 'font-size': '11px' }, above: { 980: { display: 'none' } } },
      ],
    },
    { ...tab('sliders', '{t:ui.settings}', { action: 'settings' }, 7), when: [desktop] },
  ],
};

export const shell: Node = {
  type: 'box',
  style: { ...column, height: '100%', 'background-color': '$ui.page', color: '$ui.ink', 'font-family': '$ui.font' },
  above: { 980: { 'flex-direction': 'row-reverse' } },
  children: [
    {
      type: 'slot', slot: 'children', style: { ...column, flex: '1', 'min-height': '0px', 'min-width': '0px' },
      inner: { ...column, 'flex-grow': '1', height: '100%', width: '100%' },
    },
    navigation,
    { type: 'box', when: more, press: { action: 'close', arg: 'more' }, style: dismiss },
    {
      type: 'box', id: 'vela-more-menu', when: more, escape: 'more', returnFocus: 'vela-more-trigger',
      style: panel, above: { 980: besideRail },
      children: [{ type: 'repeat', over: 'nav.destinations', item: {
        type: 'box', label: '{dest.name}', press: { action: 'library', arg: '{dest.id}' },
        style: { ...hit, ...row, gap: '12px', 'justify-content': 'flex-start', padding: '0px 10px' }, focus, hover,
        ...currentDestination({ test: 'dest.on' }, active),
        children: [...destinationIcons(20), { type: 'text', text: '{dest.name}', style: { flex: '1', 'line-clamp': '1' } }],
      } }],
    },
    { type: 'box', when: menu, press: { action: 'close', arg: 'menu' }, testId: 'profile-menu-dismiss', style: dismiss },
    { type: 'profileMenu', when: menu, escape: 'menu', returnFocus: 'profile-menu-trigger', testId: 'profile-menu-panel',
      style: panel, above: { 980: besideRail } },
  ],
};
