'use strict';
// Sign-in tokens live in safeStorage, and secrets.js refuses its plain-text backend. Chromium picks
// the backend from XDG_CURRENT_DESKTOP and falls back to plain text on desktops it does not know
// (niri, Sway, Hyprland, river, ...), even with a Secret Service such as gnome-keyring running, so
// sign-in fails there. On those desktops Vela asks for the Secret Service through libsecret.

// Desktops Chromium already maps to a real backend (KDE: kwallet; the rest: libsecret).
const KNOWN = ['gnome', 'kde', 'xfce', 'cinnamon', 'pantheon', 'unity', 'deepin', 'ukui', 'budgie', 'lxqt'];

/** The --password-store to add, or null to leave Chromium's choice alone. */
function passwordStore({ argv, env }) {
  if (argv.slice(1).some(arg => arg === '--password-store' || arg.startsWith('--password-store='))) return null;
  const desktops = String(env.XDG_CURRENT_DESKTOP || '').toLowerCase().split(':').filter(Boolean);
  if (desktops.some(desktop => KNOWN.some(known => desktop.includes(known)))) return null;
  return 'gnome-libsecret';
}

module.exports = { passwordStore };
