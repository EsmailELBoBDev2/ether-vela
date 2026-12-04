/** On web, link a screen parameter field to its next control for remote-style navigation. */
export function paramInputFocusDestination(active: number, fields: readonly boolean[], key: string): number {
  if (active < 0) return -1;
  if (key === 'ArrowDown' && fields[active] && active + 1 < fields.length) return active + 1;
  if (key === 'ArrowUp' && fields[active - 1]) return active - 1;
  return -1;
}
