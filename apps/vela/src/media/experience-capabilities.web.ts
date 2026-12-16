/** The reader mounts a custom element in the page. */
export function canReadBooks(): boolean {
  return typeof document !== 'undefined' && typeof customElements !== 'undefined';
}

/** The audio engine uses media elements, including when gapless playback is unavailable. */
export function canListen(): boolean {
  return typeof document !== 'undefined' && typeof Audio !== 'undefined';
}
