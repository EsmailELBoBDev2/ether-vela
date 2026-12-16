import { currentDestination, pinnedDestinations, section } from '../navigation';
import type { Condition, Node, Press, Style } from '../../../skin';

const row: Style = { display: 'flex', 'flex-direction': 'row', 'align-items': 'center' };
const target: Style = { ...row, 'justify-content': 'center', 'flex-shrink': '0', height: '44px', 'min-width': '44px', 'border-radius': '6px' };
const focus = { 'background-color': '$ui.ink', color: '$ui.page' };
const activeTab = { color: '$ui.accent', 'background-color': '#1ce78330' };
const menu = [{ test: 'env.viewer' }, { test: 'flag:menu' }];
const tab = (label: string, press: Press, active: Condition, icon: string): Node => ({
  type: 'box', press, label, testId: `nav-${label}`, focus, hover: { color: '$ui.accent' },
  ...currentDestination(active, activeTab),
  style: { ...target, padding: '0px 12px', color: '$ui.inkSecondary' },
  small: { padding: '0px 8px' }, tv: { padding: '0px', width: '48px' },
  children: [
    { type: 'icon', symbol: icon, when: [{ test: 'env.isTV' }], style: { width: '22px', height: '22px' } },
    { type: 'text', text: label, when: [{ test: 'env.isTV', not: true }], style: { 'font-size': '15px', 'font-weight': '650', 'white-space': 'nowrap' } },
  ],
});

export const shell: Node = {
  type: 'box', style: { display: 'flex', 'flex-direction': 'column', height: '100%', 'background-color': '$ui.page', color: '$ui.ink', 'font-family': '$ui.font' },
  tv: { 'flex-direction': 'row' },
  children: [
    {
      type: 'box', role: 'navigation', when: [{ test: 'env.viewer' }],
      style: { ...row, position: 'relative', 'z-index': '20', gap: '12px', padding: '6px 4vw', 'padding-top': 'calc(6px + env(safe-area-inset-top))', 'flex-shrink': '0' },
      small: { gap: '4px', 'padding-left': '12px', 'padding-right': '8px' },
      tv: { 'flex-direction': 'column', padding: '28px 14px', width: '84px' },
      children: [
        { type: 'box', press: { action: 'home' }, label: '{t:ui.velaHome}', style: target, focus: { 'background-color': '$ui.raised' },
          children: [{ type: 'image', src: 'assets/brand/vela-lockup.svg', alt: '', style: { width: '74px', height: '29px', 'object-fit': 'contain' }, small: { width: '54px' }, tv: { width: '54px' } }] },
        { type: 'box', style: { ...row, flex: '1', 'min-width': '0px', 'overflow-x': 'auto', 'scrollbar-width': 'none' },
          tv: { 'flex-direction': 'column', 'min-height': '0px', 'overflow-y': 'auto', gap: '8px' },
          children: [
            tab('{t:ui.home}', { action: 'home' }, section('home'), 'home'),
            { ...tab('{t:ui.live}', { action: 'live' }, section('live'), 'radio'), when: [{ test: 'nav.showLive' }] },
            ...pinnedDestinations(3, { type: 'repeat', over: 'nav.destinations', when: [{ test: 'env.small', not: true }, { test: 'env.isTV', not: true }], item: {
              ...tab('{dest.name}', { action: 'library', arg: '{dest.id}' }, { test: 'dest.on' }, 'library'),
              when: [{ test: 'dest.kind', is: 'eq', value: 'live', not: true }],
            } }),
            { type: 'box', id: 'library-trigger', testId: 'hubline-libraries', label: '{t:ui.mainNavigation}',
              press: { action: 'toggle', arg: 'navigation' }, style: target, focus,
              children: [{ type: 'icon', symbol: 'grid', style: { width: '20px', height: '20px' } }] },
          ] },
        { type: 'box', press: { action: 'search' }, label: '{t:ui.search}', ...currentDestination(section('search'), activeTab), style: target, focus,
          children: [{ type: 'icon', symbol: 'search', style: { width: '22px', height: '22px' } }] },
        { type: 'box', press: { action: 'toggle', arg: 'menu' }, id: 'profile-menu-trigger', testId: 'profile-menu',
          label: '{t:ui.profileAndAppearance}', style: target, focus,
          children: [{ type: 'text', text: '{env.viewerInitial}', style: { ...row, 'justify-content': 'center',
            width: '32px', height: '32px', 'border-radius': '16px', color: '$ui.page', 'background-color': '$ui.accent', 'font-weight': '700' } }] },
      ],
    },
    { type: 'slot', slot: 'children', style: { display: 'flex', 'flex-direction': 'column', flex: '1', 'min-height': '0px', 'min-width': '0px' },
      inner: { display: 'flex', 'flex-direction': 'column', 'flex-grow': '1', 'min-height': '0px', height: '100%', width: '100%' } },
    { type: 'box', when: [{ test: 'env.viewer' }, { test: 'flag:navigation' }], escape: 'navigation', returnFocus: 'library-trigger',
      style: { position: 'absolute', inset: '0px', 'z-index': '28' },
      children: [
        { type: 'box', press: { action: 'close', arg: 'navigation' }, label: 'Close navigation',
          style: { position: 'absolute', inset: '0px', 'background-color': '$ui.scrim' } },
        { type: 'box', role: 'navigation', label: '{t:ui.mainNavigation}', motion: 'velaPop',
          style: { position: 'absolute', top: 'calc(58px + env(safe-area-inset-top))', left: '4vw', width: '280px',
            'max-height': 'calc(100vh - 76px - env(safe-area-inset-top) - env(safe-area-inset-bottom))', 'overflow-y': 'auto',
            'background-color': '$ui.popover', 'border-radius': '12px', padding: '12px', display: 'flex', 'flex-direction': 'column' },
          tv: { left: '90px', top: '24px' },
          children: [{ type: 'repeat', over: 'nav.destinations', item: {
            type: 'box', label: '{dest.name}', press: { action: 'library', arg: '{dest.id}' }, style: { ...target, 'justify-content': 'flex-start', padding: '0px 12px' },
            ...currentDestination({ test: 'dest.on' }, activeTab),
            hover: { color: '$ui.accent' }, focus, children: [{ type: 'text', text: '{dest.name}', style: { 'line-clamp': '1' } }],
          } }] },
      ] },
    { type: 'box', when: menu, press: { action: 'close', arg: 'menu' }, label: 'Close profile menu', testId: 'profile-menu-dismiss',
      style: { position: 'absolute', inset: '0px', 'z-index': '29' } },
    { type: 'profileMenu', when: menu, escape: 'menu', returnFocus: 'profile-menu-trigger', testId: 'profile-menu-panel', motion: 'velaPop',
      style: { position: 'absolute', top: 'calc(56px + env(safe-area-inset-top))', right: '4vw', width: '268px', 'z-index': '30',
        'max-height': 'calc(100vh - 68px - env(safe-area-inset-top) - env(safe-area-inset-bottom))', 'overflow-y': 'auto',
        display: 'flex', 'flex-direction': 'column', gap: '14px', padding: '18px', 'background-color': '$ui.popover', 'border-radius': '12px' },
      tv: { left: '90px', right: 'auto', top: 'auto', bottom: '12px' } },
  ],
};
