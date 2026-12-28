#pragma once

#include "../engine/GuideEngine.h"
#include "../../common/kepler/SurfaceCanvas.h"

#include <apmf/apmf_base.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayerDelegate.h>

namespace vela::guide::kepler {

namespace gfx = native::kepler::gfx;

struct GuideDrawing : apmf::ApmfBase<GuideDrawing, gfx::IDrawableLayerDelegate> {
    explicit GuideDrawing(apmf::View<gfx::IGraphicsModule> graphics);
    void onDraw(apmf::View<gfx::ICanvas> canvas, apmf::View<gfx::IDrawableLayer> layer);
    GuideEngine engine;
    native::kepler::SurfaceCanvas canvas;
};

} // namespace vela::guide::kepler
