import { expect, test } from 'bun:test';
const { passwordStore } = require('../linux/password-store.js');

test('a desktop Chromium does not know uses the Secret Service instead of plain text', () => {
  for (const desktop of ['niri', 'sway', 'Hyprland', 'river', '']) {
    expect(passwordStore({ argv: ['vela'], env: { XDG_CURRENT_DESKTOP: desktop } })).toBe('gnome-libsecret');
  }
  expect(passwordStore({ argv: ['vela'], env: {} })).toBe('gnome-libsecret');
});

test('desktops Chromium already maps to a backend keep its choice', () => {
  for (const desktop of ['GNOME', 'ubuntu:GNOME', 'KDE', 'X-Cinnamon', 'XFCE', 'Pantheon', 'Unity', 'Budgie:GNOME', 'LXQt']) {
    expect(passwordStore({ argv: ['vela'], env: { XDG_CURRENT_DESKTOP: desktop } })).toBeNull();
  }
});

test('a store chosen on the command line is never overridden', () => {
  expect(passwordStore({ argv: ['vela', '--password-store=kwallet6'], env: { XDG_CURRENT_DESKTOP: 'niri' } })).toBeNull();
  expect(passwordStore({ argv: ['vela', '--password-store', 'basic'], env: { XDG_CURRENT_DESKTOP: 'niri' } })).toBeNull();
});
