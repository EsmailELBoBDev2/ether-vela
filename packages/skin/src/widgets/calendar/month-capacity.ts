/** The overflow control lives in the date header, leaving every item slot for an event. */
export function monthEventSplit(total: number, slots: number): { shown: number; more: number } {
  const shown = Math.min(total, slots);
  return { shown, more: total - shown };
}
