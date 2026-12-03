interface CursorState {
  playing: boolean;
  chromeUp: boolean;
  menuOpen: boolean;
  sheetOpen: boolean;
  failed: boolean;
}

export function hidesPlayerCursor({ playing, chromeUp, menuOpen, sheetOpen, failed }: CursorState): boolean {
  return playing && !chromeUp && !menuOpen && !sheetOpen && !failed;
}
