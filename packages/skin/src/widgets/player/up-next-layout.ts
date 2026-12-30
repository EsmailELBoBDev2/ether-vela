/** Fit the card inside the safe frame, including the short side of a landscape phone. */
export function upNextPanelLayout(width: number, height: number, gutter: number, preferredWidth: number, scale = 1) {
  const inset = Math.round(Math.max(0, Math.min(gutter, width * 0.05, height * 0.05)));
  const panelWidth = Math.max(0, Math.min(preferredWidth, width - inset * 2));
  const compact = panelWidth < 360 * scale || height < 420 * scale;
  return {
    inset,
    width: panelWidth,
    padding: (compact ? 10 : 14) * scale,
    gap: (compact ? 6 : 10) * scale,
    artWidth: Math.min((compact ? 96 : 136) * scale, Math.floor(panelWidth * 0.34)),
  };
}
