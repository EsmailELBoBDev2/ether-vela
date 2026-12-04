/** A native edit can append to the old field before its controlled clear reaches the input. */
export function searchTextAfterClear(
  previous: { native: string; controlled?: string; query: string },
  text: string,
  key: { key: string; eventCount: number } | undefined,
  eventCount: number,
): string {
  // Require the matching key event and an exact append. A replacement or paste can legitimately
  // start with the old query, and text from a host without numbered key events passes through.
  return key?.key && key.eventCount + 1 === eventCount
    && (text === previous.native + key.key || (previous.controlled !== undefined && text === previous.controlled + key.key))
    ? previous.query + key.key
    : text;
}
