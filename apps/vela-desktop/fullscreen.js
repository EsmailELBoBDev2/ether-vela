'use strict';

// Native entry and exit can finish asynchronously. Only completed window events are published.
function attachFullscreen(window) {
  const contents = window.webContents;
  let transition;
  const settled = () => {
    clearTimeout(transition);
    transition = undefined;
    if (!window.isDestroyed()) contents.send('vela:fullscreen', window.isFullScreen());
  };
  const toggle = () => {
    if (transition || window.isDestroyed()) return;
    // A refused transition may never emit an event. Let a later press retry it.
    transition = setTimeout(settled, 2500);
    window.setFullScreen(!window.isFullScreen());
  };
  const input = (event, key) => {
    if (key.type !== 'keyDown' || key.key !== 'Escape' || !window.isFullScreen()) return;
    event.preventDefault();
    if (!key.isAutoRepeat) toggle();
  };
  window.on('enter-full-screen', settled);
  window.on('leave-full-screen', settled);
  contents.on('before-input-event', input);
  return {
    toggle,
    dispose() {
      clearTimeout(transition);
      window.off('enter-full-screen', settled);
      window.off('leave-full-screen', settled);
      contents.off('before-input-event', input);
    },
  };
}
module.exports = { attachFullscreen };
