import { cardBelow } from '../../../grid-focus';

/** Profile columns follow the full viewport; the auth card has room for all four on desktop. */
export function profileGridColumns(width: number): 2 | 3 | 4 {
  return width < 520 ? 2 : width < 1000 ? 3 : 4;
}

export function profileInitials(name: string): string {
  return name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]!.toLocaleUpperCase()).join('') || '?';
}

export function nextProfilePin(pin: string, key: string): string {
  if (key === 'delete') return pin.slice(0, -1);
  return /^\d$/.test(key) && pin.length < 4 ? pin + key : pin;
}

/** Fit whole cards inside the TV stage's safe horizontal padding, up to six per row. */
export function tvProfileGrid(width: number) {
  const available = Math.max(1, width - 64);
  const gap = 16;
  const avatarSize = width >= 1400 ? 128 : 100;
  const cardWidth = Math.min(available, avatarSize + 44);
  const columns = Math.min(6, Math.floor((available + gap) / (cardWidth + gap)));
  return { columns, cardWidth, avatarSize: Math.min(avatarSize, Math.max(1, cardWidth - 16)), gap };
}

/** Arrow targets for the web TV preview. Native TV uses the same rows for spatial focus. */
export function tvProfileNeighbor(index: number, columns: number, total: number, key: string): number | undefined {
  switch (key) {
    case 'ArrowLeft': return index % columns > 0 ? index - 1 : undefined;
    case 'ArrowRight': return (index + 1) % columns > 0 && index + 1 < total ? index + 1 : undefined;
    case 'ArrowUp': return index >= columns ? index - columns : undefined;
    case 'ArrowDown': return cardBelow(index, columns, total);
  }
}
