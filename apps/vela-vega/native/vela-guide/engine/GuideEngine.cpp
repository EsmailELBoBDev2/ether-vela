#include "GuideEngine.h"

namespace vela::guide {

struct GuideEngine::State {};

GuideEngine::GuideEngine() noexcept = default;
GuideEngine::~GuideEngine() = default;
void GuideEngine::setData(std::string_view) noexcept {}
void GuideEngine::setChannels(std::string_view) noexcept {}
void GuideEngine::setCommand(std::string_view) noexcept {}
void GuideEngine::setSize(float, float, float) noexcept {}
bool GuideEngine::key(Key, bool, int64_t) noexcept { return false; }
void GuideEngine::focus(bool) noexcept {}
bool GuideEngine::advance(int64_t) noexcept { return false; }
void GuideEngine::draw(DrawSink&) noexcept {}
std::vector<Event> GuideEngine::takeEvents() noexcept { return {}; }
std::string_view GuideEngine::accessibilityLabel() const noexcept { return {}; }

} // namespace vela::guide
