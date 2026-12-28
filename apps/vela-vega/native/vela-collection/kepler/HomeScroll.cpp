#include <apmf/component.h>
#include <apmf/iface/com/amazon/kepler/input/events/KeyCode.h>
#include <apmf/iface/com/amazon/kepler/input/events/KeyStateEvent.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IFrame.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/ILayout.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/ILayoutDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IMountDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/react/IViewManager.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IEventDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IFocusDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IFocusManager.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IFocusState.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IFrameEvent.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IFrameEventListener.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IScrollableView.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IUIKeyEvent.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IView4.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewContext.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewDelegate.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewLifecycleListener.h>
#include <apmf/iface/com/amazon/kepler/uitoolkit/view/IViewModule.h>

#include <algorithm>
#include <chrono>

namespace vela::collection::kepler {
using apmf::ApmfBase;
using apmf::Ptr;
using apmf::View;
using namespace apmf::iface::com::amazon::kepler::uitoolkit::react;
using namespace apmf::iface::com::amazon::kepler::uitoolkit::view;
using apmf::iface::com::amazon::kepler::input::events::KeyCode;
using apmf::iface::com::amazon::kepler::input::events::KeyState;

namespace {
using Clock = std::chrono::steady_clock;
using namespace std::chrono_literals;

bool inside(View<IView> view, View<IView> parent) {
    for (; view; view = view->getParent()) if (view == parent) return true;
    return false;
}

struct HomeScrollView : ApmfBase<HomeScrollView, IViewDelegate, IViewLifecycleListener,
                                IFrameEventListener, IEventDelegate> {
    explicit HomeScrollView(View<IFocusManager> focus) : focus_(focus) {}

    void onCreate(View<IView> view, View<IViewContext> context) {
        view_ = view;
        context_ = context;
        context->addFrameEventListener(*this);
        view->addLifecycleListener(*this);
    }

    void onMount(View<IView>) {}
    void onUnmount(View<IView>) { finish(); downHeld_ = false; }

    bool dispatchKeyEvent(View<IView> view, View<IUIKeyEvent> event, View<IEventDelegate> fallback) {
        const auto key = event->getKeyStateEvent();
        const bool down = key->keyCode().value == KeyCode::DOWN.value;
        const bool pressed = down && key->state() != KeyState::UP;
        // The Vega remote can deliver consecutive DOWN events for one hold.
        const bool repeatDown = pressed && (downHeld_ || key->state() == KeyState::REPEAT);
        downHeld_ = pressed;
        if (repeatDown) {
            const auto focused = focus_->getFocusState()->findFocus(view_);
            if (!scroll_ && focused) {
                for (auto parent = focused->getParent(); parent && parent != view_; parent = parent->getParent()) {
                    const auto scroll = parent.TryQueryInterface<IScrollableView>();
                    if (scroll && scroll->getAxis() == Axis::VERTICAL) {
                        scroll_ = scroll;
                        lastFrame_ = Clock::now();
                        context_->requestFrame();
                        break;
                    }
                }
            }
            if (scroll_) {
                lastRepeat_ = Clock::now();
                return true;
            }
        }
        if (scroll_) {
            finish();
            if (down && key->state() == KeyState::UP) return true;
        }
        return fallback->dispatchKeyEvent(view, event, nullptr);
    }

    bool onFrameEvent(View<IFrameEvent>) {
        if (!scroll_) return true;
        const auto now = Clock::now();
        const auto focused = focus_->getFocusState()->findFocus(view_);
        if (!inside(focused, scroll_) || now - lastRepeat_ > 300ms) {
            finish();
            return true;
        }
        const auto height = scroll_->getSize().height;
        const auto elapsed = std::min(0.04f, std::chrono::duration<float>(now - lastFrame_).count());
        lastFrame_ = now;
        const float distance = remainder_ + height * 1.1f * elapsed;
        const int step = static_cast<int>(distance);
        remainder_ = distance - step;
        if (step > 0) scroll_->scrollTo(scroll_->getScrollPosition() + step);
        moveFocus(focused, height, now);
        // The SDK can return false on a single frame. Keep this hold even at an edge,
        // so its remaining repeats cannot fall back to individual focus jumps.
        if (scroll_) context_->requestFrame();
        return true;
    }

    bool dispatchPointerEvent(View<IView> view, View<IUIPointerEvent> event, View<IEventDelegate> fallback) {
        return fallback->dispatchPointerEvent(view, event, nullptr);
    }

    bool dispatchAxisEvent(View<IView> view, View<IUIAxisEvent> event, View<IEventDelegate> fallback) {
        return fallback->dispatchAxisEvent(view, event, nullptr);
    }

private:
    void moveFocus(View<IView> focused, float height, Clock::time_point now) {
        const auto delegate = focus_->getFocusDelegate();
        const FocusDirection direction = FocusDirection::DOWN;
        if (focused != anchor_ || (!next_ && now >= findAfter_)) {
            anchor_ = focused;
            findAfter_ = now + 100ms;
            next_ = delegate->findNextFocusableView(focused, direction, nullptr);
        }
        if (!next_ || !inside(next_, scroll_)) return;
        const auto next = next_.TryQueryInterface<IView4>();
        const auto scroll = scroll_.TryQueryInterface<IView4>();
        if (!next || !scroll) return;
        const float top = next->getGlobalLocation().y - scroll->getGlobalLocation().y;
        const float bottom = top + next->getSize().height;
        // Focus a shelf once it has scrolled into view so normal focus reveal
        // has no farther to move the scroller.
        if (top >= 0 && bottom <= height && (top + bottom) / 2 <= height * .75f) {
            if (!delegate->requestFocus(next_, &direction, nullptr, nullptr)) next_ = nullptr;
        }
    }

    void finish() {
        scroll_ = nullptr;
        anchor_ = nullptr;
        next_ = nullptr;
        remainder_ = 0;
    }

    Ptr<IFocusManager> focus_;
    View<IView> view_;
    View<IViewContext> context_;
    Ptr<IScrollableView> scroll_;
    Ptr<IView> anchor_, next_;
    Clock::time_point lastRepeat_, lastFrame_, findAfter_;
    float remainder_ = 0;
    bool downHeld_ = false;
};

struct HomeScrollManager : ApmfBase<HomeScrollManager, IViewManager, ILayoutDelegate, IMountDelegate> {
    explicit HomeScrollManager(View<IViewModule> view) : view_(view), focus_(view->makeFocusManager()) {}

    Ptr<IView> makeView() { return view_->makeViewWithDelegate(Ptr<HomeScrollView>::Make(focus_)); }

    void updateLayout(View<IView> view, View<ILayout> layout) {
        view->setSize(layout->getContentFrame()->getSize());
    }

    void mountChild(View<IView> parent, View<IView> child, int32_t index) {
        parent->addChildAtIndex(child, index);
    }

    void unmountChild(View<IView> parent, View<IView> child, int32_t) {
        parent->removeChild(child);
    }

private:
    Ptr<IViewModule> view_;
    Ptr<IFocusManager> focus_;
};
}

Ptr<IViewManager> makeHomeScrollManager(View<IViewModule> view) {
    return Ptr<HomeScrollManager>::Make(view);
}

}
