import { desktop } from '../navigation';
import type { Node, Style } from '../../../skin';
import { center, focus } from './shell';

const fill: Style = { position: 'absolute', inset: '0px' };
const gutter: Style = { 'padding-left': '4vw', 'padding-right': '4vw' };
const short = { test: 'env.shortLandscape' };
const button: Style = { ...center, 'border-radius': '5px', height: '48px', padding: '0px 22px',
  'background-color': '$ui.control', 'font-size': '16px', 'font-weight': '700' };

export const restart: Node = {
  type: 'box', style: { ...button, color: '$ui.ink', 'flex-direction': 'row', gap: '10px' },
  small: { width: '48px', padding: '0px' }, hover: { 'background-color': '$ui.controlHover' }, focus,
  children: [
    { type: 'icon', symbol: 'restart', style: { width: '18px', height: '18px' } },
    { type: 'text', text: '{t:ui.restart}', small: { display: 'none' } },
  ],
};

const hero: Node = {
  type: 'repeat', over: 'home.hero',
  item: {
    type: 'box', style: { position: 'relative', display: 'flex', 'flex-direction': 'column',
      'justify-content': 'flex-end', 'overflow-x': 'hidden', 'overflow-y': 'hidden', 'min-height': '72vh', 'padding-bottom': '22px', 'padding-top': 'calc(env(vela-page-header-bottom) + 32px)',
      'box-sizing': 'border-box', ...gutter },
    small: { 'min-height': '66vh' },
    states: [{ when: [short], style: { 'min-height': '84vh' } }],
    children: [
      { type: 'widget', widget: 'observe', params: { receipt: '{hero.receipt}' } },
      { type: 'widget', widget: 'heroArtwork', style: fill },
      { type: 'box', style: { ...fill, 'pointer-events': 'none',
        'background-image': 'linear-gradient(90deg, #070a11e6 0%, #070a1199 32%, #070a1100 76%)' },
        small: { display: 'none' } },
      { type: 'box', style: { ...fill, 'pointer-events': 'none',
        'background-image': 'linear-gradient(0deg, #070a11 0%, #070a1100 65%)' },
        small: { 'background-image': 'linear-gradient(0deg, #070a11 0%, #070a11db 25%, #070a1100 73%)' } },
      { type: 'image', src: 'assets/brand/vela-lockup.svg', alt: 'Vela', when: [desktop],
        style: { position: 'absolute', top: '38px', right: '4vw', width: '110px', height: '42px' } },
      {
        type: 'box', style: { position: 'relative', display: 'flex', 'flex-direction': 'column', gap: '12px',
          'align-items': 'flex-start', width: 'clamp(400px, 39vw, 720px)', 'max-width': '100%' },
        small: { 'align-items': 'center', width: '100%', gap: '8px' },
        children: [
          { type: 'image', when: [{ test: 'hero.logo' }], src: '{hero.logo}', alt: '{hero.name}', role: 'heading', level: 1,
            style: { width: '72%', height: '16vh', 'object-fit': 'contain' }, small: { height: '90px' },
            states: [{ when: [short], style: { height: '48px' } }] },
          { type: 'text', when: [{ test: 'hero.logo', not: true }], text: '{hero.name}', role: 'heading', level: 1,
            style: { 'font-family': '$ui.fontDisplay', 'font-size': 'clamp(52px, 5.5vw, 100px)', 'line-height': '1.08', 'line-clamp': '2' },
            small: { 'text-align': 'center', 'font-size': '46px' }, states: [{ when: [short], style: { 'font-size': '34px' } }] },
          { type: 'text', text: '{hero.factsLine}', style: { 'font-size': '15px', color: '$ui.inkSecondary', 'line-clamp': '1' },
            small: { 'font-size': '13px', 'text-align': 'center' } },
          { type: 'text', text: '{hero.summary}', when: [{ test: 'hero.summary' }, { ...short, not: true }],
            style: { 'font-size': 'clamp(16px, 1.35vw, 25px)', 'line-height': '1.35', 'line-clamp': '3' },
            small: { 'text-align': 'center', 'font-size': '14px', 'line-clamp': '2' } },
          { type: 'box', style: { display: 'flex', 'flex-direction': 'row', 'flex-wrap': 'wrap', gap: '12px', 'margin-top': '6px' },
            small: { 'justify-content': 'center' }, children: [
              { type: 'box', testId: 'hero-primary', press: { action: 'play', arg: '{hero.id}' }, when: [{ test: 'heroAct.playable' }],
                label: '{heroAct.actionLabel}', focus, hover: { 'background-color': '#dae6f8' },
                style: { ...button, 'background-color': '$ui.ink', color: '$ui.inkInverse', 'flex-direction': 'row', gap: '10px' },
                small: { padding: '0px 14px' }, children: [
                  { type: 'icon', symbol: 'play', style: { width: '18px', height: '18px' } },
                  { type: 'text', text: '{heroAct.actionLabel}' },
                ] },
              { type: 'box', testId: 'hero-more', press: { action: 'select', arg: '{hero.kindId}' },
                label: '{t:hero.moreInfo}', style: button, small: { padding: '0px 14px' }, focus,
                hover: { 'background-color': '$ui.controlHover' }, children: [{ type: 'text', text: '{t:hero.moreInfo}' }] },
            ] },
        ],
      },
    ],
  },
};

const pager: Node = {
  type: 'box', when: [{ test: 'env.heroCount', is: 'gt', value: '1' }],
  style: { ...center, 'flex-direction': 'row', height: '60px', 'background-color': '$ui.page' },
  children: [
    { type: 'repeat', over: 'home.heroes', item: {
      type: 'box', press: { action: 'pickHero', arg: '{index}' }, label: '{hero.slideLabel}', testId: 'hero-segment-{index}',
      a11y: { current: [{ test: 'index.current' }] }, style: { ...center, width: '29px', height: '44px' }, small: { width: '22px' }, focus,
      children: [{ type: 'box', style: { width: '7px', height: '7px', 'border-radius': '4px', 'background-color': '$ui.trackStrong' },
        states: [{ when: [{ test: 'index.current' }], style: { 'background-color': '$ui.ink' } }] }],
    } },
    { type: 'box', press: { action: 'toggle', arg: 'hero-paused' }, label: '{t:hero.slideshowPause}', testId: 'hero-slideshow',
      style: { ...center, width: '44px', height: '44px' }, focus,
      states: [{ when: [{ test: 'env.heroPaused' }], label: '{t:hero.slideshowPlay}', style: {} }],
      children: ['pause', 'play'].map(symbol => ({ type: 'icon', symbol, when: [{ test: 'env.heroPaused', not: symbol === 'pause' }],
        style: { width: '14px', height: '14px' } })) },
  ],
};

// Let the shared shelves keep ranked ordinals, artwork hints, progress, menus and pagination.
export const home: Node = {
  type: 'box', style: { display: 'flex', 'flex-direction': 'column' },
  states: [{ when: [{ test: 'env.heroCount', is: 'eq', value: '0' }], style: { 'padding-top': 'calc(env(vela-page-header-bottom) + 24px)' } }],
  children: [
    hero, pager,
    { type: 'text', text: '{t:ui.nothingHereYet}', role: 'status',
      when: [{ test: 'env.load', is: 'eq', value: 'ready' }, { test: 'env.rowCount', is: 'eq', value: '0' },
        { test: 'env.heroCount', is: 'eq', value: '0' }],
      style: { ...gutter, 'font-size': '22px', color: '$ui.inkSecondary', 'padding-top': '36px' } },
    { type: 'repeat', over: 'home.rows', item: { type: 'box', style: { display: 'flex', 'flex-direction': 'column' },
      children: [
        { type: 'use', template: 'velaRowWide', when: [{ test: 'row.landscape' }] },
        { type: 'use', template: 'velaRowHero', when: [{ test: 'row.landscape', not: true }, { test: 'row.layout', is: 'eq', value: 'hero' }] },
        { type: 'use', template: 'velaRowWide', when: [{ test: 'row.landscape', not: true }, { test: 'row.layout', is: 'eq', value: 'wide' }] },
        { type: 'use', template: 'velaRow', when: [{ test: 'row.landscape', not: true }, { test: 'row.layout', is: 'ne', value: 'hero' },
          { test: 'row.layout', is: 'ne', value: 'wide' }] },
      ] } },
    { type: 'widget', widget: 'sentinel', params: { on: 'home' }, when: [{ test: 'env.homeHasMore' }], style: { height: '80px' } },
  ],
};
