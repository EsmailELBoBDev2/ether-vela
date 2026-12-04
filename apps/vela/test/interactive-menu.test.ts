import { describe, expect, test } from 'bun:test';
import { canPauseInteractiveApp, interactiveMenuAction } from '../src/interactive/menu';

describe('interactive menu dismissal', () => {
  const playing = { open: true, paused: false, pausing: false, busy: false, suspended: false };

  test('opens the controls and dismisses them immediately during playback', () => {
    expect(interactiveMenuAction({ ...playing, open: false })).toBe('open');
    expect(interactiveMenuAction(playing)).toBe('close');
  });

  test('resumes a paused app before dismissing its controls', () => {
    expect(interactiveMenuAction({ ...playing, paused: true })).toBe('resume');
    expect(interactiveMenuAction({ ...playing, paused: true, busy: true })).toBe('wait');
  });

  test('keeps the controls available while playback is pausing or suspended', () => {
    expect(interactiveMenuAction({ ...playing, pausing: true, busy: true })).toBe('wait');
    expect(interactiveMenuAction({ ...playing, paused: true, suspended: true })).toBe('wait');
  });

  test('tracks commands that can pause a player without closing it', () => {
    expect(canPauseInteractiveApp('pause')).toBe(true);
    expect(canPauseInteractiveApp('suspend', false)).toBe(true);
    expect(canPauseInteractiveApp('suspend', true)).toBe(false);
    expect(canPauseInteractiveApp('suspend')).toBe(false);
    expect(canPauseInteractiveApp('resume')).toBe(false);
  });
});
