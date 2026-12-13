// JNI bridge to libass (ISC): ASS/SSA tracks rendered into an Android ARGB_8888 (premultiplied) bitmap.
#include <android/bitmap.h>
#include <ass/ass.h>
#include "../jni_checks.h"
#include "../../native/caption-lift/CaptionAss.h"
#include "../../native/caption-lift/CaptionLift.h"
#include <math.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>

typedef struct {
  ASS_Library *library;
  ASS_Renderer *renderer, *dialogueRenderer;
  int width, height, topEdge;
  double fontScale;
  char *fontPath, *family;
} Context;

typedef struct {
  ASS_Track *full, *dialogue;
} Track;

static char *copyString(JNIEnv *env, jstring value) {
  if (!value) return NULL;
  const char *chars = (*env)->GetStringUTFChars(env, value, NULL);
  if (velaClearJniException(env) || !chars) return NULL;
  char *copy = strdup(chars);
  (*env)->ReleaseStringUTFChars(env, value, chars);
  return copy;
}

static void destroyContext(Context *context) {
  if (!context) return;
  if (context->renderer) ass_renderer_done(context->renderer);
  if (context->dialogueRenderer) ass_renderer_done(context->dialogueRenderer);
  if (context->library) ass_library_done(context->library);
  free(context->fontPath);
  free(context->family);
  free(context);
}

JNIEXPORT jlong JNICALL
Java_app_ether_vela_player_AssNative_create(JNIEnv *env, jclass cls, jstring fontPath, jstring family) {
  (void)cls;
  Context *context = calloc(1, sizeof(Context));
  if (context == NULL) return 0;
  context->library = ass_library_init();
  context->renderer = context->library ? ass_renderer_init(context->library) : NULL;
  context->dialogueRenderer = context->library ? ass_renderer_init(context->library) : NULL;
  context->fontPath = copyString(env, fontPath);
  context->family = copyString(env, family);
  if (!context->renderer || !context->fontPath || !context->family) {
    destroyContext(context);
    return 0;
  }
  ass_set_extract_fonts(context->library, 1);
  // No system font provider on Android: every family resolves to added fonts or this default file.
  ass_set_fonts(context->renderer, context->fontPath, context->family, ASS_FONTPROVIDER_NONE, NULL, 0);
  if (context->dialogueRenderer) {
    ass_set_fonts(context->dialogueRenderer, context->fontPath, context->family, ASS_FONTPROVIDER_NONE, NULL, 0);
  }
  return (jlong)(intptr_t)context;
}

JNIEXPORT void JNICALL
Java_app_ether_vela_player_AssNative_addFont(JNIEnv *env, jclass cls, jlong handle, jstring name, jbyteArray data) {
  (void)cls;
  Context *context = (Context *)(intptr_t)handle;
  if (!context || !name || !data) return;
  const char *font = (*env)->GetStringUTFChars(env, name, NULL);
  if (velaClearJniException(env) || !font) return;
  jsize length = (*env)->GetArrayLength(env, data);
  jbyte *bytes = (*env)->GetByteArrayElements(env, data, NULL);
  if (!velaClearJniException(env) && bytes != NULL) {
    ass_add_font(context->library, font, (const char *)bytes, (int)length);
    (*env)->ReleaseByteArrayElements(env, data, bytes, JNI_ABORT);
  }
  (*env)->ReleaseStringUTFChars(env, name, font);
}

// Fonts added with addFont take effect when the font selection is rebuilt.
JNIEXPORT void JNICALL
Java_app_ether_vela_player_AssNative_reloadFonts(JNIEnv *env, jclass cls, jlong handle) {
  (void)env; (void)cls;
  Context *context = (Context *)(intptr_t)handle;
  if (!context) return;
  ass_set_fonts(context->renderer, context->fontPath, context->family, ASS_FONTPROVIDER_NONE, NULL, 0);
  if (context->dialogueRenderer) {
    ass_set_fonts(context->dialogueRenderer, context->fontPath, context->family, ASS_FONTPROVIDER_NONE, NULL, 0);
  }
}

JNIEXPORT jlong JNICALL
Java_app_ether_vela_player_AssNative_newTrack(JNIEnv *env, jclass cls, jlong handle, jbyteArray header) {
  (void)cls;
  Context *context = (Context *)(intptr_t)handle;
  if (!context || !header) return 0;
  jsize length = (*env)->GetArrayLength(env, header);
  jbyte *bytes = (*env)->GetByteArrayElements(env, header, NULL);
  if (velaClearJniException(env) || !bytes) return 0;
  Track *track = calloc(1, sizeof(*track));
  if (track) {
    track->full = ass_new_track(context->library);
    if (track->full) {
      ass_process_codec_private(track->full, (char *)bytes, (int)length);
      track->dialogue = context->dialogueRenderer ? ass_new_track(context->library) : NULL;
      if (track->dialogue) ass_process_codec_private(track->dialogue, (char *)bytes, (int)length);
    } else {
      free(track);
      track = NULL;
    }
  }
  (*env)->ReleaseByteArrayElements(env, header, bytes, JNI_ABORT);
  return (jlong)(intptr_t)track;
}

JNIEXPORT void JNICALL
Java_app_ether_vela_player_AssNative_addEvent(JNIEnv *env, jclass cls, jlong trackHandle, jbyteArray chunk,
                                             jlong startMs, jlong durationMs) {
  (void)cls;
  if (!trackHandle || !chunk) return;
  jsize length = (*env)->GetArrayLength(env, chunk);
  jbyte *bytes = (*env)->GetByteArrayElements(env, chunk, NULL);
  if (velaClearJniException(env) || !bytes) return;
  Track *track = (Track *)(intptr_t)trackHandle;
  int before = track->full->n_events;
  ass_process_chunk(track->full, (char *)bytes, (int)length, startMs, durationMs);
  if (track->dialogue && track->full->n_events == before + 1) {
    const ASS_Event *event = &track->full->events[before];
    const ASS_Style *style = &track->full->styles[event->Style];
    if (velaCaptionAssTopDialogue(event->Text, event->Effect, style->Alignment, style->Angle, style->FontName)) {
      ass_process_chunk(track->dialogue, (char *)bytes, (int)length, startMs, durationMs);
    }
  }
  (*env)->ReleaseByteArrayElements(env, chunk, bytes, JNI_ABORT);
}

JNIEXPORT void JNICALL
Java_app_ether_vela_player_AssNative_freeTrack(JNIEnv *env, jclass cls, jlong trackHandle) {
  (void)env; (void)cls;
  if (!trackHandle) return;
  Track *track = (Track *)(intptr_t)trackHandle;
  if (track->dialogue) ass_free_track(track->dialogue);
  ass_free_track(track->full);
  free(track);
}

static bool sameImage(const ASS_Image *a, const ASS_Image *b) {
  if (a->color != b->color || a->type != b->type || a->w != b->w || a->h != b->h ||
      a->dst_x != b->dst_x || a->dst_y != b->dst_y) return false;
  for (int row = 0; row < a->h; ++row) {
    if (memcmp(a->bitmap + (size_t)row * a->stride, b->bitmap + (size_t)row * b->stride, (size_t)a->w)) return false;
  }
  return true;
}

// Match the independently rendered dialogue with the full composite. If a collision or
// identical sign makes ownership ambiguous, keep the original composite for that frame.
static int topDialogueOffsets(ASS_Image *full, ASS_Image *dialogue, int width, int height,
                              int topEdge, double *offsets, size_t count) {
  if (!dialogue || !count) return 0;
  VelaCaptionBox *boxes = calloc(count, sizeof(*boxes));
  if (!boxes) return 0;
  size_t i = 0;
  for (const ASS_Image *image = full; image; image = image->next) {
    boxes[i++] = (VelaCaptionBox){image->dst_x, image->dst_y,
                                image->dst_x + image->w, image->dst_y + image->h, true};
  }
  for (const ASS_Image *node = dialogue; node; node = node->next) {
    if (node->w <= 0 || node->h <= 0) continue;
    size_t match = count;
    i = 0;
    for (const ASS_Image *image = full; image; image = image->next, ++i) {
      if (!sameImage(image, node)) continue;
      if (match != count || !boxes[i].forced) goto ambiguous;
      match = i;
    }
    if (match == count) goto ambiguous;
    boxes[match].forced = false;
  }
  // Translate the complete dialogue as a group so outlines, shadows and lines stay together.
  VelaCaptionBox group = {width, height, 0, 0, false};
  for (i = 0; i < count; ++i) {
    if (boxes[i].forced) continue;
    group.left = fmin(group.left, boxes[i].left);
    group.top = fmin(group.top, boxes[i].top);
    group.right = fmax(group.right, boxes[i].right);
    group.bottom = fmax(group.bottom, boxes[i].bottom);
  }
  double distance = 0;
  velaCaptionBitmapOffsets(&group, 1, (VelaCaptionBox){0, 0, width, height, false}, topEdge, height, 1, &distance);
  for (i = 0; i < count; ++i) if (!boxes[i].forced) offsets[i] = distance;
  free(boxes);
  return 1;
ambiguous:
  free(boxes);
  return 0;
}

// Renders the track at timeMs into the bitmap. 0: nothing changed since the last frame; 1: drawn; 2: blank.
// storageWidth/Height is the video's size, so scripts without PlayRes scale as the video does.
JNIEXPORT jint JNICALL
Java_app_ether_vela_player_AssNative_render(JNIEnv *env, jclass cls, jlong handle, jlong trackHandle, jlong timeMs,
                                           jobject bitmap, jint storageWidth, jint storageHeight, jint topEdge, jfloat minimumTextPixels, jboolean force) {
  (void)cls;
  Context *context = (Context *)(intptr_t)handle;
  if (!context || !trackHandle || !bitmap) return 0;
  AndroidBitmapInfo info;
  int result = AndroidBitmap_getInfo(env, bitmap, &info);
  if (velaClearJniException(env) || result != ANDROID_BITMAP_RESULT_SUCCESS ||
      info.format != ANDROID_BITMAP_FORMAT_RGBA_8888) return 0;
  if ((int)info.width != context->width || (int)info.height != context->height) {
    context->width = (int)info.width;
    context->height = (int)info.height;
    ass_set_frame_size(context->renderer, context->width, context->height);
    if (context->dialogueRenderer) ass_set_frame_size(context->dialogueRenderer, context->width, context->height);
    force = JNI_TRUE;
  }
  if (storageWidth > 0 && storageHeight > 0) {
    ass_set_storage_size(context->renderer, storageWidth, storageHeight);
    if (context->dialogueRenderer) ass_set_storage_size(context->dialogueRenderer, storageWidth, storageHeight);
  }
  if (topEdge != context->topEdge) {
    force = JNI_TRUE;
    context->topEdge = topEdge;
  }
  Track *track = (Track *)(intptr_t)trackHandle;
  const ASS_Track *full = track->full;
  double scale = 1;
  if (minimumTextPixels > 0 && full->default_style >= 0 && full->default_style < full->n_styles) {
    const ASS_Style *style = &full->styles[full->default_style];
    double authored = style->FontSize * style->ScaleY * context->height / (full->PlayResY > 0 ? full->PlayResY : 288);
    if (authored > 0 && isfinite(authored)) scale = fmax(1, minimumTextPixels / authored);
  }
  if (context->fontScale != scale) {
    int overrides = scale > 1 ? ASS_OVERRIDE_BIT_SELECTIVE_FONT_SCALE : ASS_OVERRIDE_DEFAULT;
    ass_set_selective_style_override_enabled(context->renderer, overrides);
    ass_set_font_scale(context->renderer, scale);
    if (context->dialogueRenderer) {
      ass_set_selective_style_override_enabled(context->dialogueRenderer, overrides);
      ass_set_font_scale(context->dialogueRenderer, scale);
    }
    context->fontScale = scale;
    force = JNI_TRUE;
  }
  int changed = 0;
  ASS_Image *image = ass_render_frame(context->renderer, track->full, (long long)timeMs, &changed);
  if (!changed && !force) return 0;
  void *pixels;
  result = AndroidBitmap_lockPixels(env, bitmap, &pixels);
  if (velaClearJniException(env) || result != ANDROID_BITMAP_RESULT_SUCCESS) return 0;
  for (uint32_t y = 0; y < info.height; y++) memset((uint8_t *)pixels + (size_t)y * info.stride, 0, (size_t)info.width * 4);
  int drawn = 0;
  double *offsets = NULL;
  if (image && topEdge > 0 && track->dialogue && track->dialogue->n_events > 0) {
    ASS_Image *dialogue = ass_render_frame(context->dialogueRenderer, track->dialogue, timeMs, NULL);
    size_t count = 0;
    for (const ASS_Image *node = image; node; node = node->next) ++count;
    if (dialogue) offsets = calloc(count, sizeof(*offsets));
    if (offsets) topDialogueOffsets(image, dialogue, context->width, context->height, topEdge, offsets, count);
  }
  size_t nodeIndex = 0;
  for (; image != NULL; image = image->next, ++nodeIndex) {
    if (image->w <= 0 || image->h <= 0) continue;
    uint32_t color = image->color;
    unsigned r = color >> 24, g = (color >> 16) & 0xff, b = (color >> 8) & 0xff, opacity = 255 - (color & 0xff);
    for (int y = 0; y < image->h; y++) {
      int dy = image->dst_y + y + (offsets ? (int)offsets[nodeIndex] : 0);
      if (dy < 0 || dy >= (int)info.height) continue;
      const uint8_t *mask = image->bitmap + (size_t)y * image->stride;
      uint8_t *row = (uint8_t *)pixels + (size_t)dy * info.stride;
      for (int x = 0; x < image->w; x++) {
        int dx = image->dst_x + x;
        if (dx < 0 || dx >= (int)info.width) continue;
        unsigned k = mask[x] * opacity / 255;
        if (k == 0) continue;
        uint8_t *d = row + (size_t)dx * 4; // R, G, B, A, premultiplied
        d[0] = (uint8_t)((r * k + d[0] * (255 - k)) / 255);
        d[1] = (uint8_t)((g * k + d[1] * (255 - k)) / 255);
        d[2] = (uint8_t)((b * k + d[2] * (255 - k)) / 255);
        d[3] = (uint8_t)(k + d[3] * (255 - k) / 255);
        drawn = 1;
      }
    }
  }
  free(offsets);
  result = AndroidBitmap_unlockPixels(env, bitmap);
  if (velaClearJniException(env) || result != ANDROID_BITMAP_RESULT_SUCCESS) return 0;
  return drawn ? 1 : 2;
}

JNIEXPORT void JNICALL
Java_app_ether_vela_player_AssNative_destroy(JNIEnv *env, jclass cls, jlong handle) {
  (void)env; (void)cls;
  Context *context = (Context *)(intptr_t)handle;
  destroyContext(context);
}
