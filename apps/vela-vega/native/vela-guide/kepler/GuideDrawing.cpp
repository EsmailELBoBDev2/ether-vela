#include "GuideDrawing.h"

#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayer.h>

namespace vela::guide::kepler {

GuideDrawing::GuideDrawing(apmf::View<gfx::IGraphicsModule> graphics)
    : canvas(graphics, true) {}

void GuideDrawing::onDraw(apmf::View<gfx::ICanvas> target, apmf::View<gfx::IDrawableLayer> layer) {
    const auto size = layer->getSize();
    canvas.begin(target);
    canvas.pushClip(0, 0, size.width, size.height);
    engine.draw(canvas);
    canvas.popClip();
    canvas.end();
}

} // namespace vela::guide::kepler
