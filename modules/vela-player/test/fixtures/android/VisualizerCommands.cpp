#include "commands.h"

#include <cassert>
#include <climits>

using namespace viz;

int main() {
  int32_t args[32] = {};
  assert(commandFits(FRAME_END, args, 0));
  assert(!commandFits(INT_MAX, args, 32));
  assert(!commandFits(BLIT, args, 11));
  assert(commandFits(BLIT, args, 12));

  args[7] = 5;
  assert(!commandFits(TEX_IMAGE, args, 9));
  assert(commandFits(TEX_IMAGE, args, 10));
  args[7] = -4;
  assert(!commandFits(TEX_SUB, args, 32));
  args[2] = INT_MAX;
  assert(!commandFits(BUF_DATA, args, 32));
  assert(!pixelsFit(INT_MAX, INT_MAX, 4, INT_MAX));
  assert(!pixelsFit(3, 2, 4, 23));
  assert(pixelsFit(3, 2, 4, 24));

  args[2] = M4;
  args[3] = INT_MAX;
  assert(!commandFits(UNIFORM, args, 32));
  args[3] = 1;
  assert(!commandFits(UNIFORM, args, 19));
  assert(commandFits(UNIFORM, args, 20));
  args[2] = 0;
  assert(!commandFits(UNIFORM, args, 20));
  assert(!validId(-1) && !validId(0) && !validId(INT_MAX) && validId(1));
}
