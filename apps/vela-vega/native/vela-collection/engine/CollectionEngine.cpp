#include "CollectionEngine.h"

namespace vela::collection {

struct CollectionEngine::State {};

CollectionEngine::CollectionEngine() noexcept = default;
CollectionEngine::~CollectionEngine() = default;
void CollectionEngine::setLayout(std::string_view) noexcept {}
void CollectionEngine::setPatches(std::string_view) noexcept {}
void CollectionEngine::setCommand(std::string_view) noexcept {}
void CollectionEngine::setListData(std::string_view) noexcept {}
void CollectionEngine::setListUpdates(std::string_view) noexcept {}
void CollectionEngine::setListPalette(std::string_view) noexcept {}
void CollectionEngine::setListOptions(std::string_view) noexcept {}
void CollectionEngine::setSize(float, float, float) noexcept {}
void CollectionEngine::setHeaderHeight(float) noexcept {}
bool CollectionEngine::key(Key, bool, int64_t) noexcept { return false; }
void CollectionEngine::focus(bool) noexcept {}
bool CollectionEngine::advance(int64_t) noexcept { return false; }
void CollectionEngine::draw(DrawSink&) noexcept {}
std::vector<Event> CollectionEngine::takeEvents() noexcept { return {}; }
size_t CollectionEngine::imageRequests(ImageRequest*, size_t) const noexcept { return 0; }
void CollectionEngine::setImageReady(std::string_view, bool) noexcept {}
std::string_view CollectionEngine::accessibilityLabel() const noexcept { return {}; }
float CollectionEngine::headerOffset() const noexcept { return 0; }

} // namespace vela::collection
