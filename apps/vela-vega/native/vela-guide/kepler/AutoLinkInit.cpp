#include <apmf/apmf_base.h>
#include <apmf/component.h>
#include <apmf/iface/com/amazon/apmf/InvalidArgumentError.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/Color.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ICanvas.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayer.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IDrawableLayerDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IGraphicsModule.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/IPaint.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextLayout.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextLayoutBuilder.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/graphics/ITextStyleBuilder.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IFrame.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/ILayout.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/ILayoutDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IViewManager.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IViewManagerFactory.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IView.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewContext.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewModule.h>
#include <apmf/process.h>

#include <array>

namespace vela::guide::kepler {
using apmf::ApmfBase;
using apmf::Ptr;
using apmf::StringView;
using apmf::View;
using namespace apmf::iface::com::amazon::kepler::uitoolkit::graphics;
using namespace apmf::iface::com::amazon::kepler::uitoolkit::react;
using namespace apmf::iface::com::amazon::kepler::uitoolkit::view;

struct GuideDrawing : ApmfBase<GuideDrawing, IDrawableLayerDelegate> {
    explicit GuideDrawing(View<IGraphicsModule> graphics) : paint_(graphics->makePaint()) {
        const auto style = graphics->makeTextStyleBuilder();
        style->fontSize(22);
        style->color(Color::WHITE);
        const auto labelStyle = style->build();
        constexpr std::array labels{
            "01  Newsroom", "02  Natural History", "03  Match Centre",
            "04  City Stories", "05  Science Lab", "06  Concert Hall",
        };
        for (size_t row = 0; row < labels.size(); ++row) {
            const auto label = graphics->makeAttributedText(labels[row], {});
            const auto builder = graphics->makeTextLayoutBuilder(380, label);
            builder->textStyle(labelStyle);
            rows_[row] = builder->build();
        }
    }

    void onDraw(View<ICanvas> canvas, View<IDrawableLayer> layer) {
        const auto size = layer->getSize();
        paint_->setColor({0.06f, 0.08f, 0.13f, 1.f});
        canvas->drawRect({0, 0, size.width, size.height}, paint_);
        const auto height = size.height / rows_.size();
        for (size_t row = 0; row < rows_.size(); ++row) {
            const auto y = height * row;
            paint_->setColor(row % 2 ? Color{0.16f, 0.22f, 0.35f, 1.f}
                                     : Color{0.13f, 0.19f, 0.30f, 1.f});
            canvas->drawRect({0, y, size.width, y + height - 2}, paint_);
            rows_[row]->draw(canvas, {24, y + (height - 22) / 2});
        }
    }

private:
    Ptr<IPaint> paint_;
    std::array<Ptr<ITextLayout>, 6> rows_;
};

struct GuideView : ApmfBase<GuideView, IViewDelegate> {
    explicit GuideView(View<IGraphicsModule> graphics)
        : layer_(graphics->makeDrawableLayer(Ptr<GuideDrawing>::Make(graphics))) {}

    void onCreate(View<IView>, View<IViewContext> context) {
        context->getAttachmentLayer()->addChild(layer_);
    }

    void resize(Size size) {
        layer_->setSize(size);
        layer_->invalidate();
    }

private:
    Ptr<IDrawableLayer> layer_;
};

struct GuideManager : ApmfBase<GuideManager, IViewManager, ILayoutDelegate> {
    GuideManager(View<IViewModule> view, View<IGraphicsModule> graphics)
        : view_(view), graphics_(graphics) {}

    Ptr<IView> makeView() {
        return view_->makeViewWithDelegate(Ptr<GuideView>::Make(graphics_));
    }

    void updateLayout(View<IView> view, View<ILayout> layout) {
        const auto size = layout->getContentFrame()->getSize();
        view->setSize(size);
        view->getViewDelegate().ImplCast<GuideView>()->resize(size);
    }

private:
    Ptr<IViewModule> view_;
    Ptr<IGraphicsModule> graphics_;
};

struct GuideFactory : ApmfBase<GuideFactory, IViewManagerFactory> {
    Ptr<IViewManager> makeViewManager(StringView name) {
        if (name != "VelaGuide") {
            throw apmf::InvalidArgumentError("Unknown Vela guide view");
        }
        const auto process = apmf::GetProcessObject();
        const auto view = process->getComponent("/com.amazon.kepler.uitoolkit.view")
            .TryQueryInterface<IViewModule>();
        const auto graphics = process->getComponent("/com.amazon.kepler.uitoolkit.graphics")
            .TryQueryInterface<IGraphicsModule>();
        return Ptr<GuideManager>::Make(view, graphics);
    }
};
}

APMF_COMPONENT("/org.vela.vega.guide", vela::guide::kepler::GuideFactory);
