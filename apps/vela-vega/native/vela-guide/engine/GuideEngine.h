#pragma once

#include <cstdint>
#include <memory>
#include <optional>
#include <string>
#include <string_view>
#include <vector>

namespace vela::guide {

// Colours are packed as 0xRRGGBBAA. Coordinates and text sizes are pixels.
// Text coordinates give the top-left of the layout, not the baseline.
using RGBA = uint32_t;

enum class Key { Up, Down, Left, Right, Select, Back };
enum class TextAlign { Left, Center, Right };

struct TextStyle {
    float size;
    RGBA rgba;
    std::string_view font;
    TextAlign align = TextAlign::Left;
    int weight = 400;
};

struct DrawSink {
    virtual ~DrawSink() = default;
    virtual void rect(float x, float y, float w, float h, RGBA rgba) = 0;
    virtual void roundRect(float x, float y, float w, float h, float radius,
                           RGBA rgba, float strokeWidth) = 0;
    virtual void line(float x1, float y1, float x2, float y2, RGBA rgba, float width) = 0;
    virtual void text(float x, float y, float maxWidth, TextStyle style, std::string_view value) = 0;
    virtual void image(float x, float y, float w, float h, float radius, std::string_view key) = 0;
    virtual void pushClip(float x, float y, float w, float h) = 0;
    virtual void popClip() = 0;
};

struct Event {
    enum class Type { Window, Programme, Exit };
    Type type;
    std::string channel;
    std::string id;
    int first = 0;
    int last = 0; // Exclusive.
    double from = 0;
    double to = 0;
    std::optional<double> requestedMinute;
    double minute = 0;
    double startsAt = 0;
    bool press = false;
    bool focused = false;
    bool toolbar = false;
    bool navigation = false;
};

struct GuideEngine {
    GuideEngine() noexcept;
    ~GuideEngine();
    GuideEngine(const GuideEngine&) = delete;
    GuideEngine& operator=(const GuideEngine&) = delete;

    void setData(std::string_view json) noexcept;
    // NativeGuideProps supplies the full lineup separately from data.rows.
    void setChannels(std::string_view json) noexcept;
    // The surface handles the command’s focus request and calls focus on host focus changes.
    void setCommand(std::string_view json) noexcept;
    // Measured size is in pixels. density converts data and typography from dp.
    void setSize(float w, float h, float density) noexcept;
    bool key(Key key, bool down, int64_t ns) noexcept;
    void focus(bool focused) noexcept;
    bool advance(int64_t ns) noexcept;
    void draw(DrawSink& sink) noexcept;
    std::vector<Event> takeEvents() noexcept;
    // Borrowed until the next prop update or engine destruction.
    std::string_view accessibilityLabel() const noexcept;

private:
    struct State;
    std::unique_ptr<State> state;
};

} // namespace vela::guide
