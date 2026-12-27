import { fittingLines } from '../../vertical-fit';

// All vertical lengths here are in document units. The frame leaves room for
// the navigation bar above and the viewport gutter below.
export function titleFrameRoom(height: number, scale: number): number {
  const gutter = height * 0.04;
  return (height - Math.max(gutter, 92 * scale) - gutter) / scale;
}

const SUMMARY_LINE = 17 * 1.6;
const TOP = 52;
const GAP = 24;
const ACTION_MARGIN = 10;
const MIN_TOP = 14;
const MIN_GAP = 8;
const GAPS = 6;
// Eyebrow, one title line, facts, ratings, media badges, More, two action
// rows (including their gap), bottom padding and focus clearance.
const TITLE_LINE = Math.ceil(84 * 1.1);
const REQUIRED = 16 + TITLE_LINE + 20 + 26 + 32 + 30 + (58 * 2 + 12) + 20;

export function titleHeaderFit(room: number, logo = false, episodeContext = false) {
  const required = REQUIRED + (logo ? 150 - TITLE_LINE : 0) + (episodeContext ? 26 : 0);
  const gaps = GAPS + Number(episodeContext);
  const minimum = required + MIN_TOP + gaps * MIN_GAP;
  const fullCopy = minimum + 3 * SUMMARY_LINE;
  const spare = TOP - MIN_TOP + gaps * (GAP - MIN_GAP) + ACTION_MARGIN;
  const space = room >= 720 ? 1 : Math.max(0, Math.min(1, (room - fullCopy) / spare));
  const lines = fittingLines(room - minimum, SUMMARY_LINE, 3, 1);
  const headingReduction = Math.max(0, minimum + SUMMARY_LINE - room);
  return {
    tight: space < 1,
    top: MIN_TOP + (TOP - MIN_TOP) * space,
    gap: MIN_GAP + (GAP - MIN_GAP) * space,
    actionMargin: ACTION_MARGIN * space,
    lines,
    titleSize: Math.max(40, 84 - headingReduction / 1.04),
    logoHeight: Math.max(58, 150 - headingReduction),
  };
}
