import type { BoxNode, Condition, Node, Press, Style } from '../../../skin';

export const row: Style = { display: 'flex', 'flex-direction': 'row', 'align-items': 'center' };
export const column: Style = { display: 'flex', 'flex-direction': 'column' };
export const fill: Style = { position: 'absolute', inset: '0px' };
export const icon = (symbol: string, size = 20): Node => ({
  type: 'icon', symbol, style: { width: size + 'px', height: size + 'px', 'flex-shrink': '0' },
});
const glass: Style = {
  'background-color': 'blur-surface($ui.glass)', 'backdrop-filter': 'blur(24px)',
  border: '1px solid $ui.glassEdge', 'box-sizing': 'border-box',
};
const selected: Style = { 'background-color': '$ui.ink', color: '$ui.inkInverse' };
const viewer = { test: 'env.viewer' };
const tv = { test: 'env.tv' };
const drawer = { test: 'flag:drawer' };
const menu = { test: 'flag:menu' };
const brand: Node = { type: 'image', src: 'assets/brand/vela-lockup.svg', alt: 'Vela', style: { width: '74px', height: '28px' } };

const libraries = { test: 'flag:libraries' };
// Media takes priority: a music library can have the same kind as a TV library.
const mediaIcons = { music: 'album', book: 'library', audiobook: 'speaker', podcast: 'artist', photo: 'grid' };
const kindIcons = { movies: 'disc', shows: 'tv', tv: 'tv', live: 'radio', calendar: 'calendar', sports: 'trophy' };
function symbols(test: string, icons: Record<string, string>, fallback: Node[]): Node[] {
  const other = Object.keys(icons).map(value => ({ test, is: 'ne' as const, value }));
  return [
    ...Object.entries(icons).map(([value, symbol]): Node => ({ ...icon(symbol, 26), when: [{ test, is: 'eq', value }] })),
    { type: 'box', when: other, children: fallback },
  ];
}
const libraryIcons = symbols('dest.media', mediaIcons, symbols('dest.kind', kindIcons, [icon('layers', 26)]));

const sideLink: Style = { gap: '18px', padding: '0px 22px', height: '64px', 'font-size': '23px', 'border-radius': '32px' };
const libraryLinks: Node = {
  type: 'repeat', over: 'nav.destinations',
  item: {
    type: 'box', label: '{dest.name}', testId: 'nav-{dest.id}', press: { action: 'library', arg: '{dest.id}' },
    a11y: { current: [{ test: 'dest.on' }] },
    style: { ...row, 'flex-shrink': '0', gap: '12px', 'border-radius': '24px', padding: '0px 16px', height: '48px', 'font-weight': '600' },
    states: [
      { when: [tv, { test: 'dest.on' }], style: { ...sideLink, 'background-color': '$ui.controlHover' } },
      { when: [tv], style: sideLink },
      { when: [{ test: 'dest.on' }], style: { 'background-color': '$ui.controlHover' } },
    ],
    hover: { 'background-color': '$ui.controlHover' }, focus: selected,
    children: [
      ...libraryIcons,
      { type: 'text', text: '{dest.name}', style: { 'line-clamp': '1', flex: '1' } },
    ],
  },
};

function destinations(side: boolean): Node[] {
  const link = (label: string, symbol: string, press: Press, on: Condition[], testId: string): BoxNode => ({
    type: 'box', label, press, testId, a11y: { current: on },
    style: {
      ...row, 'flex-shrink': '0', 'border-radius': '999px', gap: side ? '18px' : '8px',
      height: side ? '64px' : '46px', padding: side ? '0px 22px' : '0px 16px',
      'font-size': side ? '23px' : '16px', 'font-weight': '600', color: '$ui.ink',
    },
    small: { ...column, gap: '2px', 'justify-content': 'center', padding: '0px 10px', 'font-size': '11px' },
    states: [{ when: on, style: { 'background-color': '$ui.controlHover' } }],
    hover: { 'background-color': '$ui.controlHover' }, focus: selected,
    children: [icon(symbol, side ? 26 : 19), { type: 'text', text: label, style: { 'line-clamp': '1', 'max-width': side ? '232px' : '180px' }, small: { 'max-width': '92px' } }],
  });
  const search = link('{t:ui.search}', 'search', { action: 'search' }, [{ test: 'env.route', is: 'eq', value: 'search' }], 'nav-search');
  const library = link('{t:ui.library}', 'library', { action: 'only', arg: 'libraries', focus: 'library-links' }, [libraries], 'nav-library');
  return [
    ...(side ? [search] : []),
    link('{t:ui.home}', 'home', { action: 'home' }, [{ test: 'env.section', is: 'eq', value: 'home' }], 'nav-home'),
    side ? libraryLinks : { ...library, id: 'library-trigger', a11y: { expanded: [libraries], haspopup: 'menu' } },
    ...(!side ? [search] : []),
    { ...link('{t:ui.live}', 'radio', { action: 'live' }, [{ test: 'env.section', is: 'eq', value: 'live' }], 'nav-live'),
      when: [{ test: 'nav.showLive' }, { test: 'env.hasLiveLibrary', not: true }] },
  ];
}

const profile: BoxNode = {
  type: 'box', id: 'profile-menu-trigger', testId: 'profile-menu', label: '{t:ui.profileAndAppearance}',
  press: { action: 'only', arg: 'menu' }, a11y: { expanded: [menu], haspopup: 'dialog' },
  style: { ...row, ...glass, 'justify-content': 'center', width: '44px', height: '44px', 'border-radius': '999px', 'font-weight': '700' },
  focus: selected, children: [{ type: 'text', text: '{env.viewerInitial}', style: { ...row, 'justify-content': 'center', width: '40px', height: '40px', 'border-radius': '20px' } }],
};

const expanded: Style = { height: '92vh', width: '344px', 'border-radius': '32px', 'background-color': '$ui.glass' };
const sidebar: Node = {
  type: 'box', role: 'navigation', when: [viewer, tv], focusWithin: true,
  style: { ...column, ...glass, position: 'absolute', top: '4vh', left: '3vw', width: '154px', height: '60px',
    'overflow-x': 'hidden', 'overflow-y': 'hidden', 'border-radius': '30px', 'z-index': '22' },
  focus: expanded, states: [{ when: [drawer], style: expanded }],
  children: [
    { type: 'box', id: 'drawer-trigger', label: '{t:ui.moreNavLabel}', press: { action: 'only', arg: 'drawer', focus: 'drawer-links' },
      style: { ...row, width: '150px', height: '60px', 'justify-content': 'center', gap: '8px', 'flex-shrink': '0' },
      focus: { 'background-color': '$ui.controlHover', 'border-radius': '30px' }, children: [icon('back'), brand] },
    { type: 'box', id: 'drawer-links', style: { ...column, width: '342px', height: 'calc(92vh - 62px)', 'box-sizing': 'border-box', 'flex-shrink': '0', padding: '18px 10px', gap: '6px', 'overflow-y': 'auto' },
      children: [{ ...profile, style: { ...profile.style, ...row, width: '100%', 'flex-shrink': '0', height: '60px', gap: '16px', 'font-size': '22px' },
        children: [icon('person', 26), { type: 'text', text: '{env.viewer}', style: { 'line-clamp': '1' } }] }, ...destinations(true)] },
  ],
};

const dismiss = (flag: string, level: string): Node => ({
  type: 'box', when: [viewer, { test: 'flag:' + flag }], press: { action: 'close', arg: flag },
  label: '{t:ui.close}', style: { ...fill, 'z-index': level, 'background-color': 'transparent' },
});

export const shell: Node = {
  type: 'box', style: { ...column, height: '100%', 'min-height': '0px', 'background-color': '$ui.page', color: '$ui.ink', 'font-family': '$ui.font' },
  children: [
    { type: 'box', when: [viewer, { ...tv, not: true }],
      style: { ...row, position: 'absolute', left: '0px', right: '0px', top: '0px', padding: '0px 4vw', 'padding-top': 'env(safe-area-inset-top)',
        'justify-content': 'space-between', 'z-index': '20', height: '64px', gap: '18px' },
      children: [{ type: 'box', style: { position: 'absolute', left: '0px', right: '0px', top: '0px', height: 'calc(145px + env(safe-area-inset-top))',
        'pointer-events': 'none', 'background-image': 'linear-gradient(180deg, #000000a6 0%, #00000000 100%)' } }, brand, profile] },
    { type: 'box', role: 'navigation', when: [viewer, { ...tv, not: true }],
      style: { ...row, ...glass, position: 'absolute', 'align-self': 'center', bottom: 'calc(12px + env(safe-area-inset-bottom))',
        'max-width': '94vw', padding: '5px', 'overflow-x': 'auto', 'scrollbar-width': 'none', 'border-radius': '32px', 'z-index': '21' },
      children: destinations(false) },
    { type: 'slot', slot: 'children', style: { ...column, flex: '1', 'min-height': '0px' },
      inner: { ...column, 'flex-grow': '1', height: '100%', width: '100%', 'min-height': '0px' } },
    dismiss('libraries', '23'),
    { type: 'box', id: 'library-links', when: [viewer, libraries], escape: 'libraries', returnFocus: 'library-trigger',
      style: { ...column, ...glass, position: 'absolute', 'align-self': 'center', bottom: 'calc(78px + env(safe-area-inset-bottom))',
        width: 'min(340px, 90vw)', 'max-height': '65vh', padding: '10px', 'overflow-y': 'auto', 'z-index': '24', 'border-radius': '26px' },
      children: [libraryLinks] },
    dismiss('drawer', '21'), sidebar,
    dismiss('menu', '29'),
    { type: 'profileMenu', testId: 'profile-menu-panel', when: [viewer, menu], escape: 'menu', returnFocus: 'profile-menu-trigger',
      style: { ...column, ...glass, position: 'absolute', top: 'calc(68px + env(safe-area-inset-top))', right: '4vw',
        width: 'min(310px, 92vw)', 'max-height': 'calc(100vh - 90px - env(safe-area-inset-top) - env(safe-area-inset-bottom))',
        'overflow-y': 'auto', 'z-index': '30', 'border-radius': '24px', padding: '20px', gap: '14px', 'background-color': '$ui.popover' } },
  ],
};
