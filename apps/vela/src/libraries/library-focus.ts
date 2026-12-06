const ROW = '[data-testid^="library-row-"], [data-testid^="library-focus-"]';
const CONTROL = '[data-library-column]:not([aria-disabled="true"]):not(:disabled)';

export function moveLibraryFocus(event: {
  key?: string;
  currentTarget: unknown;
  preventDefault(): void;
  stopPropagation(): void;
}) {
  const direction = event.key;
  if (direction !== 'ArrowUp' && direction !== 'ArrowDown' && direction !== 'ArrowLeft' && direction !== 'ArrowRight') return;
  const control = event.currentTarget as HTMLElement;
  const row = control.closest(ROW);
  const manager = row?.closest('[data-testid="library-manager"]');
  if (!row || !manager) return;

  const horizontal = direction === 'ArrowLeft' || direction === 'ArrowRight';
  const step = direction === 'ArrowLeft' || direction === 'ArrowUp' ? -1 : 1;
  const siblings = Array.from(horizontal ? row.querySelectorAll<HTMLElement>(CONTROL) : manager.querySelectorAll(ROW));
  const next = siblings[siblings.indexOf(horizontal ? control : row) + step];
  const destination = horizontal ? next as HTMLElement | undefined
    : next?.querySelector<HTMLElement>(`${CONTROL}[data-library-column="${control.dataset.libraryColumn}"]`)
      ?? next?.querySelector<HTMLElement>(CONTROL);
  event.preventDefault();
  event.stopPropagation();
  destination?.focus();
}
