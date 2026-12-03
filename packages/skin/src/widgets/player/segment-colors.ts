/** A menu segment's fill and label. Only the current choice is filled. Focus never changes either
 * colour: on TV the shared focus ring carries it, so a focused segment keeps the contrast the
 * palette check guarantees for an unfocused one. */
export function segmentColors(palette: { ink: string; inkInverse: string }, on: boolean) {
  return on
    ? { background: palette.ink, label: palette.inkInverse }
    : { background: 'transparent', label: palette.ink };
}
