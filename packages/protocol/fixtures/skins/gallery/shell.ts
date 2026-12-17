import { currentDestination, pinnedDestinations, section, desktop } from '../navigation';
import type { BoxNode, Condition, Node, Style } from '../../../skin';

export const focus: Style = { 'box-shadow': '0px 0px 0px 3px #ffffff' };
export const center: Style = { display: 'flex', 'align-items': 'center', 'justify-content': 'center' };
const onRail = (style: Style) => ({ above: { 980: style } });
const viewer = { test: 'env.viewer' };
const menu = [viewer, { test: 'flag:menu' }];
const rail = desktop;
const tool: Style = { ...center, width: '46px', height: '46px', 'flex-shrink': '0', 'border-radius': '23px' };
const kind = (value: string, not = false): Condition => ({ test: 'dest.kind', is: 'eq', value, not });

function link(symbol: string, label: string, press: BoxNode['press'], active: Condition, when?: Condition[]): BoxNode {
  return {
    type: 'box', press, label, when, testId: 'nav-' + label,
    style: { ...tool, 'overflow-x': 'hidden', color: '$ui.inkSecondary', width: 'auto', padding: '0px 12px' },
    ...onRail({ 'flex-direction': 'row', width: '100%', 'justify-content': 'flex-start', gap: '20px', padding: '0px 14px' }),
    hover: { 'background-color': '$ui.control' }, focus: { ...focus, 'background-color': '$ui.raised' },
    ...currentDestination(active, { color: '$ui.inkInverse', 'background-color': '$ui.ink' }),
    children: [
      { type: 'icon', symbol, style: { width: '20px', height: '20px', 'flex-shrink': '0' }, when: [rail] },
      { type: 'text', text: label, ...onRail({ 'flex-shrink': '1', 'min-width': '0px', 'line-clamp': '1' }), style: { 'flex-shrink': '0', 'font-size': '15px', 'font-weight': '650' } },
    ],
  };
}

// Books, albums and video can share a server library kind. Prefer the
// destination's explicit medium and fall back to its kind for older servers.
const mediaIcons = { music: 'album', audiobook: 'speaker', book: 'library', podcast: 'lyrics', photo: 'grid' };
const byKind: Condition[] = Object.keys(mediaIcons).map(value => ({ test: 'dest.media', is: 'ne', value }));
const library = (symbol: string, ...when: Condition[]) =>
  link(symbol, '{dest.name}', { action: 'library', arg: '{dest.id}' }, { test: 'dest.on' }, [kind('live', true), ...when]);

const destinations = {
  type: 'repeat', over: 'nav.destinations',
  item: {
    type: 'box', style: { 'flex-shrink': '0', display: 'flex', 'flex-direction': 'column' },
    children: [
      link('radio', '{dest.name}', { action: 'live' }, section('live'), [kind('live'), { test: 'nav.showLive' }]),
      ...Object.entries(mediaIcons).map(([value, symbol]) => library(symbol, { test: 'dest.media', is: 'eq', value })),
      library('disc', ...byKind, kind('movies')),
      library('tv', ...byKind, kind('shows')),
      library('layers', ...byKind, kind('movies', true), kind('shows', true)),
    ],
  },
} satisfies Node;

const sections: Node[] = [
  link('home', '{t:ui.home}', { action: 'home' }, section('home')),
  destinations,
  link('radio', '{t:ui.live}', { action: 'live' }, section('live'), [{ test: 'nav.showLive' }, { test: 'env.hasLiveLibrary', not: true }]),
];

// Keep the first three destinations in viewer order. The overflow panel follows
// the same ordering, including plugin pages and any viewer-visible live library.
const direct = 3;
const more = { test: 'flag:more' };
const railLinks: Node[] = [
  link('search', '{t:ui.search}', { action: 'search' }, section('search')),
  link('home', '{t:ui.home}', { action: 'home' }, section('home')),
  ...pinnedDestinations(direct, destinations),
  link('radio', '{t:ui.live}', { action: 'live' }, section('live'), [{ test: 'nav.showLive' }, { test: 'env.hasLiveLibrary', not: true }]),
  {
    ...link('more', '{t:ui.moreNav}', { action: 'only', arg: 'more', focus: 'gallery-overflow' }, more,
      [{ test: 'env.libraryCount', is: 'gt', value: String(direct) }]),
    id: 'gallery-more', label: '{t:ui.moreNavLabel}', testId: 'nav-more',
    a11y: { expanded: [more], haspopup: 'menu' },
  },
];

const overflow: Node = {
  type: 'box', when: [viewer, rail, more], escape: 'more', returnFocus: 'gallery-more',
  style: { position: 'absolute', inset: '0px', 'z-index': '28' },
  children: [
    { type: 'box', press: { action: 'close', arg: 'more' }, label: '{t:ui.closeMoreNav}',
      style: { position: 'absolute', inset: '0px', 'background-color': '$ui.scrim' } },
    { type: 'box', role: 'navigation', id: 'gallery-overflow', label: '{t:ui.moreNavLabel}',
      style: { position: 'absolute', left: '80px', top: '10vh', width: 'min(360px, 60vw)', 'max-height': '80vh',
        'overflow-y': 'auto', display: 'flex', 'flex-direction': 'column', padding: '12px',
        'background-color': '$ui.popover', 'border-radius': '10px' },
      children: [{ ...destinations, when: [{ test: 'index.label', is: 'gt', value: String(direct) }] }] },
  ],
};

// The compact header and TV rail own separate hover and focus state. A
// pointer over the compact header must not open the rail when it mounts.
function navigation(wide: boolean): BoxNode {
  return {
    type: 'box', role: 'navigation', when: [viewer, wide ? rail : { ...rail, not: true }],
    style: { position: 'absolute', top: '0px', left: '0px', right: '0px', 'z-index': '20',
      display: wide ? 'none' : 'flex', 'align-items': 'center', 'flex-direction': 'row', padding: '8px 4vw',
      'padding-top': 'calc(env(safe-area-inset-top) + 8px)', 'background-color': '$ui.glass',
      ...(wide && { right: 'auto', bottom: '0px', width: '76px', padding: '16px 0px', 'padding-top': '16px',
        'flex-direction': 'column', 'justify-content': 'center', 'background-color': '$ui.page', 'overflow-x': 'hidden' }) },
    ...onRail({ display: wide ? 'flex' : 'none' }),
    ...(wide && { focusWithin: true,
      focus: { width: 'min(360px, 50vw)' }, hover: { width: 'min(360px, 50vw)' } }),
    children: [
      { type: 'box', style: { position: 'absolute', inset: '0px', 'pointer-events': 'none', 'background-color': '$ui.glass' } },
      ...(wide ? [{
        type: 'box', children: railLinks,
        style: { display: 'flex', 'flex-direction': 'column', 'overflow-y': 'auto', 'overflow-x': 'hidden',
          'flex-shrink': '1', 'min-height': '0px', gap: '10px', width: '100%', 'box-sizing': 'border-box',
          padding: '6px 14px', 'align-items': 'stretch', 'scrollbar-width': 'none' },
      }] satisfies Node[] : [
        { type: 'image', src: 'assets/brand/vela-lockup.svg', alt: 'Vela',
          style: { width: '78px', height: '30px', 'margin-right': '12px' }, small: { width: '54px' } },
        { type: 'box', style: { display: 'flex', 'flex-direction': 'row', flex: '1', 'min-width': '0px',
          'overflow-x': 'auto', 'scrollbar-width': 'none', padding: '4px' },
          below: { 960: { display: 'none' } }, children: sections },
        { type: 'box', style: { display: 'none' },
          below: { 960: { display: 'flex', flex: '1', 'align-items': 'flex-start' } },
          children: [{ type: 'box', id: 'mobile-navigation-trigger', testId: 'mobile-navigation',
            press: { action: 'toggle', arg: 'navigation' }, label: '{t:ui.mainNavigation}',
            a11y: { expanded: [{ test: 'flag:navigation' }], haspopup: 'menu' }, style: tool, focus,
            children: [{ type: 'icon', symbol: 'menu', style: { width: '24px', height: '24px' } }] }],
        },
        { type: 'box', press: { action: 'search' }, label: '{t:ui.search}', style: tool, focus,
          ...currentDestination(section('search'), { color: '$ui.inkInverse', 'background-color': '$ui.ink' }),
          children: [{ type: 'icon', symbol: 'search', style: { width: '23px', height: '23px' } }] },
      ] satisfies Node[]),
      { type: 'box', press: { action: 'toggle', arg: 'menu' }, label: '{t:ui.profileAndAppearance}',
        id: 'profile-menu-trigger', testId: 'profile-menu', style: tool, focus,
        children: [{ type: 'text', text: '{env.viewerInitial}', style: { ...center, width: '32px', height: '32px',
          'border-radius': '16px', 'background-color': '#384860', 'font-weight': '700', 'font-size': '15px' } }] },
    ],
  };
}

export const shell: Node = {
  type: 'box',
  style: { display: 'flex', 'flex-direction': 'column', height: '100%', 'min-height': '0px',
    'background-color': '$ui.page', color: '$ui.ink', 'font-family': '$ui.font' },
  states: [{ when: [viewer, rail], style: { 'padding-left': '76px', 'box-sizing': 'border-box' } }],
  children: [
    navigation(false),
    navigation(true),
    { type: 'slot', slot: 'children', style: { display: 'flex', 'flex-direction': 'column', flex: '1', 'min-height': '0px' },
      inner: { display: 'flex', 'flex-direction': 'column', 'flex-grow': '1', 'min-height': '0px', height: '100%', width: '100%' } },
    { type: 'box', when: [viewer, { test: 'flag:navigation' }], escape: 'navigation', returnFocus: 'mobile-navigation-trigger',
      style: { display: 'none' },
      below: { 960: { display: 'flex', position: 'absolute', inset: '0px', 'z-index': '28' } },
      children: [
        { type: 'box', press: { action: 'close', arg: 'navigation' }, label: 'Close navigation',
          style: { position: 'absolute', inset: '0px', 'background-color': '$ui.scrim' } },
        { type: 'box', role: 'navigation', label: '{t:ui.mainNavigation}', children: sections,
          style: { position: 'absolute', left: '4vw', width: 'min(320px, 92vw)', 'box-sizing': 'border-box',
            top: 'calc(env(safe-area-inset-top) + 60px)', 'max-height': 'calc(100vh - 76px - env(safe-area-inset-top) - env(safe-area-inset-bottom))',
            'overflow-y': 'auto', display: 'flex', 'flex-direction': 'column', padding: '12px',
            'background-color': '$ui.popover', 'border-radius': '10px' } },
      ] },
    overflow,
    { type: 'box', when: menu, press: { action: 'close', arg: 'menu' }, label: 'Close profile menu',
      testId: 'profile-menu-dismiss', style: { position: 'absolute', inset: '0px', 'z-index': '29' } },
    { type: 'profileMenu', when: menu, testId: 'profile-menu-panel', escape: 'menu', returnFocus: 'profile-menu-trigger',
      style: { position: 'absolute', top: 'calc(env(safe-area-inset-top) + 68px)', right: '4vw', 'z-index': '30',
        'max-height': 'calc(100vh - 84px - env(safe-area-inset-top) - env(safe-area-inset-bottom))', 'overflow-y': 'auto',
        width: 'min(300px, 92vw)', 'box-sizing': 'border-box', padding: '18px', display: 'flex', 'flex-direction': 'column',
        gap: '12px', 'border-radius': '10px', 'background-color': '$ui.popover' },
      ...onRail({ left: '82px', right: 'auto' }) },
  ],
};
