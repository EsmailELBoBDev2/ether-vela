#pragma once

#include "../engine/GuideEngine.h"

#include <apmf/apmf_base.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayerDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IGraphicsModule.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IPaint.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextLayout.h>
#include <apmf/ptr.h>

#include <unordered_map>

namespace vela::guide::kepler {

namespace gfx = apmf::iface::com::amazon::kepler::uitoolkit::graphics;

struct GuideDrawing : apmf::ApmfBase<GuideDrawing, gfx::IDrawableLayerDelegate>, DrawSink {
    explicit GuideDrawing(apmf::View<gfx::IGraphicsModule> graphics);
    void onDraw(apmf::View<gfx::ICanvas> canvas, apmf::View<gfx::IDrawableLayer> layer);
    GuideEngine engine;

private:
    struct Layout {
        std::string text;
        std::string font;
        TextStyle style;
        int width;
        unsigned frame;
        apmf::Ptr<gfx::ITextLayout> value;
    };

    void rect(float x, float y, float w, float h, RGBA rgba) override;
    void roundRect(float x, float y, float w, float h, float radius, RGBA rgba, float stroke) override;
    void line(float x1, float y1, float x2, float y2, RGBA rgba, float width) override;
    void text(float x, float y, float width, TextStyle style, std::string_view text) override;
    void image(float x, float y, float w, float h, float radius, std::string_view key) override;
    void pushClip(float x, float y, float w, float h) override;
    void popClip() override;
    void paint(RGBA rgba, float stroke);

    apmf::Ptr<gfx::IGraphicsModule> graphics_;
    apmf::Ptr<gfx::IPaint> paint_;
    apmf::View<gfx::ICanvas> canvas_;
    unsigned frame_ = 0;
    std::unordered_multimap<size_t, Layout> layouts_;
};

}
