// The Apple TV remote trace observes; it does not hook the app. Lab builds turn it on, but even there it
// must not wrap the application's event dispatch, replace React Native's methods or attach to React
// Native's recognizers: what it logs comes from the player's own press scope and public notifications.
import { expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ios = join(import.meta.dir, '..', 'ios');
// The remote's files: the trace, the press scope and their wiring in the module.
const remote = readdirSync(ios).filter(file => /^TV(Remote|Press)\w*\.swift$/.test(file) || file === 'VelaPlayerModule.swift');

test('no Swift source of the remote wraps sendEvent:, swizzles a method or adds a recognizer target', () => {
  expect(existsSync(join(ios, 'TVRemotePresses.swift'))).toBe(false);
  expect(remote).toContain('TVRemoteTrace.swift');
  const hooks = /sendEvent:|method_setImplementation|method_exchangeImplementations|class_addMethod|class_replaceMethod|\.addTarget\(/;
  const found = remote.filter(file => hooks.test(readFileSync(join(ios, file), 'utf8')));
  expect(found).toEqual([]);
});

test('the remote trace still logs the press scope and the two public notifications', () => {
  const trace = readFileSync(join(ios, 'TVRemoteTrace.swift'), 'utf8');
  expect(trace).toContain('TVPressScope.trace =');
  expect(trace).toContain('RCTTVNavigationEventNotification');
  expect(trace).toContain('UIFocusSystem.didUpdateNotification');
  expect(trace).not.toContain('didBecomeVisibleNotification');
});
