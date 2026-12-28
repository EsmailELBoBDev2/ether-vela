#include "GuideDrawing.h"

#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ICanvas.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayer.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IParagraphStyleBuilder.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IPathBuilder.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextLayoutBuilder.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextStyleBuilder.h>
#include <apmf/string.h>
#include <apmf/string_view.h>

#include <algorithm>
#include <cmath>
#include <functional>

namespace vela::guide::kepler {
using apmf::String;
using apmf::StringView;
using apmf::View;
using namespace gfx;

namespace {
Color toColor(RGBA rgba) {
    constexpr auto unit = 1.f / 255.f;
    return {((rgba >> 24) & 255u) * unit, ((rgba >> 16) & 255u) * unit,
            ((rgba >> 8) & 255u) * unit, (rgba & 255u) * unit};
}

TextAlignment align(TextAlign align) {
    switch (align) {
    case TextAlign::Center: return TextAlignment::CENTER;
    case TextAlign::Right: return TextAlignment::RIGHT;
    case TextAlign::Left: return TextAlignment::LEFT;
    }
    return TextAlignment::LEFT;
}

constexpr size_t maxLayouts = 1024;
}

GuideDrawing::GuideDrawing(View<IGraphicsModule> graphics)
    : graphics_(graphics), paint_(graphics->makePaint()) {
    paint_->setAntiAlias(true);
    layouts_.reserve(maxLayouts);
}

void GuideDrawing::onDraw(View<ICanvas> canvas, View<IDrawableLayer> layer) {
    const auto size = layer->getSize();
    ++frame_;
    canvas_ = canvas;
    pushClip(0, 0, size.width, size.height);
    engine.draw(*this);
    popClip();
    canvas_ = nullptr;
    if (layouts_.size() > maxLayouts) {
        for (auto it = layouts_.begin(); it != layouts_.end();) {
            it = frame_ - it->second.frame > 4 ? layouts_.erase(it) : std::next(it);
        }
    }
}

void GuideDrawing::paint(RGBA rgba, float stroke) {
    paint_->setColor(toColor(rgba));
    paint_->setStyle(stroke > 0 ? PaintStyle::STROKE : PaintStyle::FILL);
    if (stroke > 0) paint_->setStrokeWidth(stroke);
}

void GuideDrawing::rect(float x, float y, float w, float h, RGBA rgba) {
    paint(rgba, 0);
    canvas_->drawRect({x, y, x + w, y + h}, paint_);
}

void GuideDrawing::roundRect(float x, float y, float w, float h, float radius, RGBA rgba, float stroke) {
    paint(rgba, stroke);
    const Point corner{radius, radius};
    canvas_->drawRRect({{x, y, x + w, y + h}, corner, corner, corner, corner}, paint_);
}

void GuideDrawing::line(float x1, float y1, float x2, float y2, RGBA rgba, float width) {
    if (x1 == x2) {
        rect(x1 - width / 2, std::min(y1, y2), width, std::abs(y2 - y1), rgba);
    } else if (y1 == y2) {
        rect(std::min(x1, x2), y1 - width / 2, std::abs(x2 - x1), width, rgba);
    } else {
        const auto path = graphics_->makePathBuilder();
        path->moveTo({x1, y1});
        path->lineTo({x2, y2});
        paint(rgba, width);
        canvas_->drawPath(path->build(), paint_);
    }
}

void GuideDrawing::text(float x, float y, float width, TextStyle style, std::string_view text) {
    if (text.empty() || width < 1 || style.size <= 0) return;
    const int columns = static_cast<int>(width);
    size_t hash = std::hash<std::string_view>{}(text);
    for (const size_t part : {std::hash<std::string_view>{}(style.font), size_t(columns),
                              std::hash<float>{}(style.size), size_t(style.rgba),
                              size_t(style.align), size_t(style.weight)}) {
        hash = hash * 31 + part;
    }
    const auto candidates = layouts_.equal_range(hash);
    for (auto it = candidates.first; it != candidates.second; ++it) {
        auto& cached = it->second;
        if (cached.text == text && cached.font == style.font && cached.width == columns &&
            cached.style.size == style.size && cached.style.rgba == style.rgba &&
            cached.style.align == style.align && cached.style.weight == style.weight) {
            cached.frame = frame_;
            cached.value->draw(canvas_, {x, y});
            return;
        }
    }

    const auto ink = graphics_->makeTextStyleBuilder();
    ink->fontSize(style.size);
    ink->color(toColor(style.rgba));
    // The SDK declares FontWidth::NORMAL as 5 but the ARMv7 stub does not export it.
    ink->fontStyle(graphics_->makeFontStyle({static_cast<uint32_t>(style.weight)}, {5}, FontSlant::UPRIGHT));
    if (!style.font.empty()) ink->fontFamilies({String(StringView(style.font.data(), style.font.size()))});

    const auto paragraph = graphics_->makeParagraphStyleBuilder();
    paragraph->maxLines(1);
    paragraph->ellipsis("…");
    paragraph->textAlignment(align(style.align));
    const auto attributed = graphics_->makeAttributedText(StringView(text.data(), text.size()), {});
    const auto builder = graphics_->makeTextLayoutBuilder(static_cast<float>(columns), attributed);
    builder->textStyle(ink->build());
    builder->paragraphStyle(paragraph->build());
    auto layout = builder->build();
    layout->draw(canvas_, {x, y});
    const std::string font(style.font);
    style.font = {};
    layouts_.emplace(hash, Layout{std::string(text), font, style, columns, frame_, std::move(layout)});
}

void GuideDrawing::image(float, float, float, float, float, std::string_view) {
    // The rail underneath this slot remains visible while artwork is unavailable.
}

void GuideDrawing::pushClip(float x, float y, float w, float h) {
    canvas_->save();
    canvas_->clipRect({x, y, x + w, y + h});
}

void GuideDrawing::popClip() {
    canvas_->restore();
}
}
