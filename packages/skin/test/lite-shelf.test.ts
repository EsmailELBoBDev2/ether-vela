import { expect, test } from 'bun:test';
import { flattenShelfPaint } from '../src/lite-shelf';

test('lite header and badge keep solid ink without clips or compositing', () => {
  const rows: Record<string, string> = { 'background-image': 'linear-gradient(red, blue)', 'background-color': 'red',
    'box-shadow': '0 0 0 1px black', 'text-shadow': '0 0 5px black', 'mask-image': 'fade',
    'border-radius': '999px', overflow: 'hidden', filter: 'blur(2px)', 'backdrop-filter': 'blur(2px)',
    opacity: '0.86', width: '41%' };
  flattenShelfPaint(rows, false);
  expect(rows).toEqual({ 'background-color': 'red', width: '41%' });
});

test('artwork retains its decode radius and focus stroke, and rails retain scrolling and hidden controls', () => {
  const rows: Record<string, string> = { 'border-radius': '8px', 'overflow-x': 'scroll', 'overflow-y': 'clip', opacity: '0', outline: '3px solid white' };
  flattenShelfPaint(rows, true);
  expect(rows).toEqual({ 'border-radius': '8px', 'overflow-x': 'scroll', opacity: '0', outline: '3px solid white' });
});
