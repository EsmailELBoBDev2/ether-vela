#pragma once

#include "../../common/Surface.h"

#include <cstddef>
#include <memory>
#include <vector>

namespace vela::collection {

using native::DrawSink;
using native::Event;
using native::Key;

struct ImageRequest {
    // Borrowed until the next engine mutation. For authenticated art the
    // surface resolves headers from the original drawing payload by this key.
    std::string_view key;
    std::string_view uri;
    std::string_view fit;
};

struct CollectionEngine {
    CollectionEngine() noexcept;
    ~CollectionEngine();
    CollectionEngine(const CollectionEngine&) = delete;
    CollectionEngine& operator=(const CollectionEngine&) = delete;

    void setLayout(std::string_view json) noexcept;
    void setPatches(std::string_view json) noexcept;
    void setCommand(std::string_view json) noexcept;
    // Android list data, row updates, palette, and the remaining scalar props.
    void setListData(std::string_view json) noexcept;
    void setListUpdates(std::string_view json) noexcept;
    void setListPalette(std::string_view json) noexcept;
    void setListOptions(std::string_view json) noexcept;
    void setSize(float width, float height, float density) noexcept;
    void setHeaderHeight(float points) noexcept;
    bool key(Key key, bool down, int64_t ns) noexcept;
    void focus(bool focused) noexcept;
    bool advance(int64_t ns) noexcept;
    void draw(DrawSink& sink) noexcept;
    std::vector<Event> takeEvents() noexcept;
    // Copies at most capacity borrowed views, with visible assets first.
    size_t imageRequests(ImageRequest* requests, size_t capacity) const noexcept;
    void setImageReady(std::string_view key, bool ready) noexcept;
    std::string_view accessibilityLabel() const noexcept;
    float headerOffset() const noexcept;

private:
    struct State;
    std::unique_ptr<State> state;
};

} // namespace vela::collection
