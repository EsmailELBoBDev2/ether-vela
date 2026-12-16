import type { BoxNode, Node } from '../../../skin';
import { column, fill, icon, is, light, off, ring, row, set } from './look';

const heading: Node = {
  type: 'text', text: '{hero.name}', role: 'heading', level: 1,
  style: { 'font-size': 'clamp(38px, 4vw, 76px)', 'font-weight': '900', 'letter-spacing': '-0.035em', 'line-height': '1.05', 'line-clamp': '2' },
  small: { 'font-size': '32px', 'text-align': 'center' },
};
const button = (play: boolean, symbol: string, text: string): BoxNode => ({
  type: 'box',
  style: {
    ...row, position: 'relative', 'justify-content': 'center', 'border-radius': '30px', 'font-size': '17px',
    'font-weight': '700', gap: '9px', padding: '0px 24px', height: '50px', 'box-sizing': 'border-box',
    ...(play ? light : { 'background-color': '$ui.control', border: '1px solid $ui.glassEdge', color: '#ffffff' }),
  },
  small: { 'font-size': '14px', height: '44px', 'min-height': '44px', padding: '0px 10px', gap: '6px',
    ...(play ? { 'flex-grow': '1' } : { width: '44px' }), 'border-radius': '24px' },
  hover: { opacity: '0.85' }, focus: { ...ring, 'box-shadow': '0px 0px 0px 2px #000000' },
  children: [icon(symbol, 19), { type: 'text', text, small: play ? {} : { display: 'none' }, style: { 'line-clamp': '1' } }],
});
export const heroRestart = button(false, 'restart', '{t:ui.restart}');
const action = (play: boolean): Node => ({
  ...button(play, play ? 'play-fill' : 'info', play ? '{heroAct.actionLabel}' : '{s:info}'),
  type: 'box', when: play ? [set('heroAct.playable')] : [], testId: play ? 'hero-primary' : 'hero-info',
  label: play ? '{heroAct.actionLabel}' : '{s:info}',
  press: play ? { action: 'play', arg: '{hero.id}' } : { action: 'select', arg: '{hero.kindId}' },
});
const billboard: Node = {
  type: 'repeat', over: 'home.hero',
  item: {
    type: 'box', testId: 'ribbon-billboard',
    style: {
      ...column, position: 'relative', 'min-height': 'clamp(350px, 57vh, 740px)', 'justify-content': 'flex-end',
      'overflow-x': 'hidden', 'overflow-y': 'hidden',
    },
    small: { margin: '6px 14px 18px', 'border-radius': '14px', 'min-height': 'clamp(330px, 54vh, 540px)' },
    states: [{ when: [set('env.shortLandscape')], style: { 'min-height': '235px' } }],
    children: [
      { type: 'widget', widget: 'observe', params: { receipt: '{hero.receipt}' } },
      { type: 'widget', widget: 'heroArtwork', style: fill },
      {
        type: 'box', style: { ...fill, 'background-image':
          'linear-gradient(90deg, #000000db 0%, #00000088 34%, #00000000 76%), linear-gradient(0deg, #000000 0%, #00000000 50%)' },
        small: { 'background-image': 'linear-gradient(0deg, #141414 0%, #000000cc 22%, #00000000 70%)' },
      },
      // Extend black past the shared header scrim, then reveal the image continuously.
      {
        type: 'box', style: { position: 'absolute', top: '0px', left: '0px', right: '0px', height: '226px',
          'background-image': 'linear-gradient(180deg, #000000 0%, #000000 40%, #00000000 100%)' },
        small: { height: '164px' },
      },
      {
        type: 'box', style: { ...column, position: 'relative', width: 'min(660px, 70%)', 'box-sizing': 'border-box',
          padding: '32px 40px 44px', 'padding-top': 'calc(env(vela-page-header-bottom) + 22px)', gap: '14px', 'align-items': 'flex-start' },
        small: { padding: '16px 10px', 'padding-top': '72px', width: '100%', gap: '10px', 'align-items': 'center' },
        children: [
          {
            type: 'image', when: [set('hero.logo')], src: '{hero.logo}', alt: '{hero.name}', role: 'heading', level: 1,
            style: { height: 'clamp(84px, 14vh, 160px)', width: 'min(420px, 90%)', 'object-fit': 'contain' },
            small: { height: '86px', width: '80%' }, fallback: heading,
          },
          { ...heading, when: [off('hero.logo')] },
          { type: 'text', text: '{hero.metaLine}', style: { 'font-size': '15px', 'font-weight': '700', 'line-clamp': '1' }, small: { 'font-size': '13px' } },
          { type: 'text', text: '{hero.summary}', when: [set('hero.summary'), off('env.small'), off('env.shortLandscape')],
            style: { 'font-size': '17px', 'line-height': '1.35', 'line-clamp': '3', 'text-shadow': '0px 1px 4px #000000' } },
          { type: 'box', style: { ...row, gap: '10px', 'flex-wrap': 'wrap' }, small: { width: '100%', gap: '6px' }, children: [action(true), action(false)] },
        ],
      },
      {
        type: 'box', when: [{ test: 'env.heroCount', is: 'gt', value: '1' }],
        style: { ...row, position: 'absolute', bottom: '22px', right: '40px', gap: '4px' },
        small: { top: '12px', bottom: 'auto', right: '12px' },
        children: [{ type: 'repeat', over: 'home.heroes', item: {
          type: 'box', press: { action: 'pickHero', arg: '{index}' }, label: '{s:featured}', a11y: { current: [set('index.current')] },
          style: { width: '18px', height: '5px', 'background-color': '#ffffff77', 'border-radius': '3px' },
          states: [{ when: [set('index.current')], style: { 'background-color': '$ui.accent' } }], focus: ring,
        } }],
      },
    ],
  },
};

export const home: Node = {
  type: 'box', style: { ...column, position: 'relative', 'padding-bottom': '36px' },
  children: [
    { type: 'widget', widget: 'contentLoader', when: [is('env.load', 'loading')] },
    { type: 'box', when: [is('env.load', 'failed')], style: { ...column, padding: '40px', gap: '24px' }, children: [
      { type: 'text', text: '{s:failed}' },
      { type: 'box', when: [set('env.canRetry')], press: { action: 'retry' }, label: '{s:retry}', style: { ...light, padding: '14px' }, children: [{ type: 'text', text: '{s:retry}' }] },
    ] },
    { type: 'box', when: [is('env.load', 'ready')], style: column, children: [
      billboard,
      { type: 'text', when: [is('env.rowCount', '0'), is('env.heroCount', '0')], text: '{s:empty}', style: { padding: '40px' } },
      { type: 'repeat', over: 'home.rows', item: { type: 'use', template: 'shelf' } },
      { type: 'widget', widget: 'sentinel', params: { on: 'home' }, when: [set('env.homeHasMore')], style: { height: '100px' } },
    ] },
  ],
};
