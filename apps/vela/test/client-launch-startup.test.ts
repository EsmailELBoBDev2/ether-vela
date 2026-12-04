import { expect, test } from 'bun:test';
import { clientLaunchStartupPhase } from '../src/interactive/startup';

test('reads the optional download phase and preserves existing progress for unknown or absent values', () => {
  expect(clientLaunchStartupPhase({ phase: 'downloading' }, 'loading')).toBe('downloading');
  expect(clientLaunchStartupPhase({ phase: 'starting' }, 'downloading')).toBe('starting');
  expect(clientLaunchStartupPhase({ phase: 'loading' })).toBe('loading');
  expect(clientLaunchStartupPhase({ phase: 'future-phase' }, 'loading')).toBe('loading');
  expect(clientLaunchStartupPhase({ phase: 'downloading-later' })).toBeUndefined();
  expect(clientLaunchStartupPhase(undefined)).toBeUndefined();
  expect(clientLaunchStartupPhase(null, 'starting')).toBe('starting');
});
