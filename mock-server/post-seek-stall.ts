/** Browser fixture for a decoder that lands a seek, briefly plays, then freezes until reopened. */
export function stallAfterNextSeek() {
  const stage = document.querySelector('[data-testid="watch-stage"]');
  const video = Array.from(stage?.querySelectorAll('*') ?? [])
    .map(element => element.shadowRoot?.querySelector('video')).find(Boolean);
  if (!video) throw new Error('The mock decoder needs a native video element');

  video.addEventListener('seeked', () => {
    const landed = video.currentTime;
    const stop = () => {
      if (video.currentTime < landed + 0.5) return;
      video.removeEventListener('timeupdate', stop);
      video.pause();
      // The device's play intent is still active even though its decoder stopped.
      Object.defineProperty(video, 'paused', { configurable: true, get: () => false });
      video.addEventListener('loadstart', () => {
        Reflect.deleteProperty(video, 'paused');
        document.documentElement.dataset.mockSeekReopened = 'true';
      }, { once: true });
      video.dispatchEvent(new Event('waiting'));
      document.documentElement.dataset.mockSeekStalled = 'true';
    };
    video.addEventListener('timeupdate', stop);
  }, { once: true });
  return null;
}
