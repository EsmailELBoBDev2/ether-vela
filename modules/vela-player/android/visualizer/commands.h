// GLES command framing for packages/visualizer/runtime/PROTOCOL.md.
#pragma once
#include <cstdint>

namespace viz {
enum Op {
  TEX_CREATE = 1, TEX_DELETE, TEX_IMAGE, TEX_SUB, TEX_PARAM, TEX_MIPMAP, FB_CREATE, FB_DELETE, FB_ATTACH_TEX,
  FB_ATTACH_RB, RB_CREATE, RB_DELETE, RB_STORAGE, BUF_CREATE, BUF_DATA, VAO_CREATE, VAO_ATTRIB, VAO_ELEMENTS,
  USE_PROGRAM, UNIFORM, BIND_FB, VIEWPORT, CLEAR, STATE, BIND_TEX, DRAW, DRAW_ELEMENTS, BLIT, PROGRAM_DELETE,
  FRAME_END, TEX_IMAGE_HOST,
};
enum UK { F1 = 1, F2, F3, F4, I1, M3, M4 };

// The producer mints small positive IDs. Bound sparse allocations independently of batch size.
inline constexpr int maxId = (1 << 20) - 1;
inline bool validId(int id) { return id > 0 && id <= maxId; }
inline int bytesWords(int len) { return len / 4 + (len % 4 != 0); }
inline int uniformComponents(int kind) {
  constexpr int components[] = {0, 1, 2, 3, 4, 1, 9, 16};
  return kind >= F1 && kind <= M4 ? components[kind] : 0;
}

// Check the full command before any operands are read by the executor.
inline bool commandFits(int op, const int32_t* args, int remaining) {
  constexpr int widths[] = {0, 1, 1, 8, 8, 3, 1, 1, 1, 3, 3, 1, 1, 5, 1, 3, 1, 10, 2,
                            1, 4, 1, 4, 6, 6, 2, 5, 6, 12, 1, 0, 7};
  static_assert(sizeof(widths) / sizeof(*widths) == TEX_IMAGE_HOST + 1);
  if (op < TEX_CREATE || op > TEX_IMAGE_HOST) return false;
  const int width = widths[op];
  if (remaining < width) return false;
  switch (op) {
    case TEX_IMAGE:
    case TEX_SUB:
    case BUF_DATA: {
      const int bytes = args[width - 1];
      return bytes >= 0 && bytesWords(bytes) <= remaining - width;
    }
    case UNIFORM: {
      const int comps = uniformComponents(args[2]), count = args[3];
      return comps && count >= 0 && count <= (remaining - width) / comps;
    }
    case TEX_IMAGE_HOST: return validId(args[4]) && args[6] == 0;
    default: return true;
  }
}

// The protocol uses tightly packed pixels. Use division so dimensions cannot overflow.
inline bool pixelsFit(int width, int height, int bytesPerPixel, int bytes) {
  if (width < 0 || height < 0 || bytesPerPixel <= 0 || bytes < 0) return false;
  return height == 0 || width <= bytes / bytesPerPixel / height;
}
}  // namespace viz
