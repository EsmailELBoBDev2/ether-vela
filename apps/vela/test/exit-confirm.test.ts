import { describe, expect, test } from 'bun:test';
import { createExitConfirm, EXIT_CONFIRM_WINDOW_MS } from '../src/exit-confirm';

describe('createExitConfirm', () => {
  test('prompts on first Back and exits on second Back within the window', () => {
    const confirm = createExitConfirm(EXIT_CONFIRM_WINDOW_MS);
    expect(confirm.press(1000)).toBe('confirm');
    expect(confirm.isArmed(2000)).toBe(true);
    expect(confirm.press(2500)).toBe('exit');
    expect(confirm.isArmed(2500)).toBe(false);
  });

  test('re-prompts after the confirmation window expires', () => {
    const confirm = createExitConfirm(2500);
    expect(confirm.press(1000)).toBe('confirm');
    expect(confirm.isArmed(3501)).toBe(false);
    expect(confirm.press(3501)).toBe('confirm');
    expect(confirm.press(4000)).toBe('exit');
  });

  test('reset disarms a pending exit confirmation', () => {
    const confirm = createExitConfirm(2500);
    expect(confirm.press(1000)).toBe('confirm');
    confirm.reset();
    expect(confirm.isArmed(1100)).toBe(false);
    expect(confirm.press(1200)).toBe('confirm');
  });
});
