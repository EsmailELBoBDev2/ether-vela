import type { Css } from './translate';

/** Normalize the resolved look, including focus overlays, before translation can
 * turn masks, gradients and filters into additional native views. The artwork
 * frame keeps its radius only until layout resolves it to points for decode. */
export function flattenShelfPaint(rows: Css, artwork: boolean) {
  delete rows['background-image'];
  delete rows['mask-image'];
  delete rows['backdrop-filter'];
  delete rows.filter;
  delete rows['box-shadow'];
  delete rows['text-shadow'];
  if (!artwork) delete rows['border-radius'];
  if (rows.opacity !== undefined && Number(rows.opacity) > 0) delete rows.opacity;
  for (const key of ['overflow', 'overflow-x', 'overflow-y']) {
    if (rows[key] === 'hidden' || rows[key] === 'clip') delete rows[key];
  }
}
