import type { Condition, Node, Style } from '../../../skin';

export const set = (test: string): Condition => ({ test });
export const off = (test: string): Condition => ({ test, not: true });
export const is = (test: string, value: string): Condition => ({ test, is: 'eq', value });
export const fill: Style = { position: 'absolute', inset: '0px' };
export const row: Style = { display: 'flex', 'flex-direction': 'row', 'align-items': 'center' };
export const column: Style = { display: 'flex', 'flex-direction': 'column' };
export const font = '"Ribbon Roboto", Roboto, system-ui, sans-serif';
export const icon = (symbol: string, size = 22): Node => ({
  type: 'icon', symbol, style: { width: size + 'px', height: size + 'px', 'flex-shrink': '0' },
});
export const light: Style = { 'background-color': '#ffffff', color: '#000000' };
export const ring: Style = { outline: '3px solid #ffffff' };
