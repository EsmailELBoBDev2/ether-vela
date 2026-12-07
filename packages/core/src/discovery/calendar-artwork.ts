import type { ArtworkRef } from '../wire';
import { artworkURL, type Images } from './artwork';

export interface CalendarArtworkBox {
  width: number;
  height: number;
  pixelRatio: number;
  artWidth: number;
}

const titleArt = new Set<ArtworkRef['kind']>(['poster', 'backdrop']);
const eventArt = new Set<ArtworkRef['kind']>(['poster', 'backdrop', 'still', 'thumb']);

export function calendarArtwork(artwork: ArtworkRef[], images: Images, box: CalendarArtworkBox): string | undefined {
  if (box.width <= 0 || box.height <= 0) return;
  const width = box.width * box.pixelRatio;
  const height = box.height * box.pixelRatio;
  const candidates = artwork.flatMap(ref => {
    if (!eventArt.has(ref.kind)) return [];
    const sizes = ref.sizes.filter(size => size.url);
    if (!sizes.length) return [];
    const largest = sizes.reduce((best, size) => size.width * size.height > best.width * best.height ? size : best);
    const measured = largest.width > 0 && largest.height > 0;
    const aspect = measured ? largest.width / largest.height : ref.kind === 'poster' ? 2 / 3 : 16 / 9;
    // A cover crop needs enough pixels on both axes, even when the box is narrow.
    const requestWidth = Math.min(box.artWidth, Math.ceil(Math.max(width, height * aspect)));
    const requestHeight = requestWidth / aspect;
    const coverage = measured ? Math.min(1, largest.width / requestWidth, largest.height / requestHeight) : 1;
    return [{ ref: { ...ref, sizes }, requestWidth, requestHeight, coverage,
      primary: Number(titleArt.has(ref.kind)), crop: Math.abs(Math.log(aspect / (width / height))) }];
  });
  // Once a source can fill the box at native density, prefer title art over episode stills
  // and thumbnails, then the aspect that preserves more of the original composition.
  candidates.sort((a, b) => b.coverage - a.coverage || b.primary - a.primary || a.crop - b.crop);
  for (const { ref, requestWidth, requestHeight } of candidates) {
    try {
      const url = artworkURL(ref, requestWidth, requestHeight, images);
      if (url) return url;
    } catch {
      // A malformed optional source must not hide the event or its other artwork.
    }
  }
}
