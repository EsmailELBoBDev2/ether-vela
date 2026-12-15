#ifndef VELA_CAPTION_ASS_H
#define VELA_CAPTION_ASS_H

#include <ctype.h>
#include <stdbool.h>
#include <string.h>

static inline bool velaCaptionAssFormatting(const char *start, const char *end,
                                           bool transform, int *alignment) {
  static const char *const tags[] = {
    "alpha", "b", "be", "blur", "bord", "c", "fad", "fade", "fe", "fn", "fs",
    "fscx", "fscy", "fsp", "i", "k", "K", "kf", "ko", "kt", "q", "s", "shad",
    "u", "xbord", "xshad", "ybord", "yshad", "1a", "2a", "3a", "4a", "1c", "2c", "3c", "4c",
  };
  for (const char *cursor = start; cursor < end;) {
    if (*cursor++ != '\\') continue;
    const char *tag = cursor;
    int depth = 0;
    while (cursor < end && (*cursor != '\\' || depth > 0)) {
      if (*cursor == '(') ++depth;
      if (*cursor == ')' && --depth < 0) return false;
      ++cursor;
    }
    if (depth != 0) return false;
    const char *stop = cursor;
    while (stop > tag && isspace((unsigned char)stop[-1])) --stop;
    if (stop - tag == 3 && tag[0] == 'a' && tag[1] == 'n' && tag[2] >= '1' && tag[2] <= '9') {
      if (!transform) return false;
      if (*alignment == 0) *alignment = tag[2] - '0';
      continue;
    }
    if (transform && stop - tag > 3 && tag[0] == 't' && tag[1] == '(' && stop[-1] == ')') {
      const char *inner = memchr(tag + 2, '\\', (size_t)(stop - tag - 3));
      if (!inner || !velaCaptionAssFormatting(inner, stop - 1, false, alignment)) return false;
      continue;
    }
    bool formatting = false;
    for (size_t i = 0; i < sizeof(tags) / sizeof(*tags); ++i) {
      size_t length = strlen(tags[i]);
      if ((size_t)(stop - tag) < length || memcmp(tag, tags[i], length) != 0) continue;
      const char *value = tag + length;
      if (strcmp(tags[i], "fn") == 0) {
        formatting = !memchr(value, '@', (size_t)(stop - value));
      } else {
        formatting = value == stop || strchr("0123456789-+& (\t", *value) != NULL;
      }
      if (formatting) break;
    }
    if (!formatting) return false;
  }
  return true;
}

// Style alignment uses libass's bit field. The first numbered override takes precedence.
static inline bool velaCaptionAssTopDialogue(const char *text, const char *effect, int styleAlignment,
                                           double angle, const char *font) {
  if (!text || angle != 0 || (font && font[0] == '@')) return false;
  while (effect && *effect) if (!isspace((unsigned char)*effect++)) return false;
  int alignment = 0;
  for (const char *open = strchr(text, '{'); open;) {
    const char *close = strchr(open + 1, '}');
    if (!close || !velaCaptionAssFormatting(open + 1, close, true, &alignment)) return false;
    open = strchr(close + 1, '{');
  }
  return alignment ? alignment >= 7 : (styleAlignment & 12) == 4;
}

#endif
