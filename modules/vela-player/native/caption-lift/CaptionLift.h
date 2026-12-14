#ifndef VELA_CAPTION_LIFT_H
#define VELA_CAPTION_LIFT_H

#include <math.h>
#include <stdbool.h>
#include <stddef.h>
#include <stdlib.h>

typedef struct {
  double left, top, right, bottom;
  bool forced;
} VelaCaptionBox;

static inline bool velaCaptionOverlaps(const VelaCaptionBox box, const VelaCaptionBox band) {
  return fmin(box.right, band.right) > fmax(box.left, band.left) &&
         fmin(box.bottom, band.bottom) > fmax(box.top, band.top);
}

static inline bool velaCaptionMoves(VelaCaptionBox box, VelaCaptionBox band, double anchorTop) {
  return !box.forced && box.bottom > anchorTop && velaCaptionOverlaps(box, band);
}

// The lowest cue anchors its overlapping, unforced pieces. Preserve the group geometry and
// stop at the screen edge or one pixel before a stationary sign.
static inline void velaCaptionBitmapLifts(const VelaCaptionBox *boxes, size_t count,
                                         VelaCaptionBox band, double ceiling, double pixel,
                                         double *lifts) {
  const VelaCaptionBox *anchor = NULL;
  for (size_t i = 0; i < count; ++i) {
    lifts[i] = 0;
    const VelaCaptionBox *box = &boxes[i];
    if (!velaCaptionOverlaps(*box, band)) continue;
    if (!anchor || box->bottom > anchor->bottom ||
        (box->bottom == anchor->bottom && (box->top < anchor->top ||
         (box->top == anchor->top && box->left <= anchor->left)))) {
      anchor = box;
    }
  }
  if (!anchor || anchor->forced) return;

  double distance = anchor->bottom - band.top;
  for (size_t i = 0; i < count; ++i) {
    const VelaCaptionBox box = boxes[i];
    if (!velaCaptionMoves(box, band, anchor->top)) continue;
    distance = fmin(distance, box.top - ceiling);
    for (size_t j = 0; j < count; ++j) {
      const VelaCaptionBox other = boxes[j];
      if (other.left >= other.right || other.top >= other.bottom ||
          other.top >= box.bottom || fmin(other.right, box.right) < fmax(other.left, box.left) ||
          velaCaptionMoves(other, band, anchor->top)) continue;
      distance = fmin(distance, box.top - other.bottom - pixel);
    }
  }

  for (size_t i = 0; i < count; ++i) {
    if (velaCaptionMoves(boxes[i], band, anchor->top)) lifts[i] = fmax(0, distance);
  }
}
// Mirror the bottom-band calculation around the screen's horizontal axis.
// Positive offsets move down and negative offsets move up.
static inline void velaCaptionBitmapOffsets(const VelaCaptionBox *boxes, size_t count,
                                           VelaCaptionBox screen, double top, double bottom,
                                           double pixel, double *offsets) {
  const VelaCaptionBox band = {screen.left, bottom, screen.right, screen.bottom, false};
  velaCaptionBitmapLifts(boxes, count, band, screen.top, pixel, offsets);
  for (size_t i = 0; i < count; ++i) offsets[i] = 0 - offsets[i];
  if (top <= screen.top || !count) return;

  VelaCaptionBox *reflected = calloc(count, sizeof(*reflected));
  double *lifts = calloc(count, sizeof(*lifts));
  if (reflected && lifts) {
    const double axis = screen.top + screen.bottom;
    for (size_t i = 0; i < count; ++i) {
      VelaCaptionBox box = boxes[i];
      reflected[i] = (VelaCaptionBox){box.left, axis - box.bottom, box.right, axis - box.top, box.forced};
    }
    const VelaCaptionBox topBand = {screen.left, axis - top, screen.right, screen.bottom, false};
    velaCaptionBitmapLifts(reflected, count, topBand, screen.top, pixel, lifts);
    for (size_t i = 0; i < count; ++i) offsets[i] += lifts[i];
  }
  free(reflected);
  free(lifts);
}
#endif
