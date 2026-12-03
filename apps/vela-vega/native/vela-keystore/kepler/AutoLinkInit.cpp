#include "turbo-modules/VelaKeystore.h"

#include <Kepler/turbomodule/KeplerTurboModuleRegistration.h>

extern "C" {
__attribute__((visibility("default"))) void
autoLinkKeplerTurboModulesV1() noexcept {
  using namespace vela;
  KEPLER_REGISTER_TURBO_MODULE(VelaKeystore);
}
}
