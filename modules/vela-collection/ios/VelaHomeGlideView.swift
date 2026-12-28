#if os(tvOS)
import ExpoModulesCore
import React
import UIKit

/// Installs the held-key path on the authored Home's React Native scroller.
final class VelaHomeGlideView: ExpoView {
    var reduceMotion = false {
        didSet { if reduceMotion { endGlide() } }
    }
    private weak var scrolling: UIScrollView?
    private var wasScrollEnabled = true
    private var wasAnimatingFocus: Bool?
    private var displayLink: CADisplayLink?
    private var lastFrame: CFTimeInterval = 0
    private var lastFocusCheck: CFTimeInterval = 0

    override func didMoveToWindow() {
        super.didMoveToWindow()
        let center = NotificationCenter.default
        center.removeObserver(self)
        if window != nil {
            center.addObserver(self, selector: #selector(remote(_:)),
                name: Notification.Name("RCTTVNavigationEventNotification"), object: nil)
        } else { endGlide() }
    }

    @objc private func remote(_ note: Notification) {
        guard let event = note.object as? [String: Any], let type = event["eventType"] as? String,
              let action = event["eventKeyAction"] as? Int else { return }
        if type == "longDown" {
            if action == 0 { beginGlide() }
            else { endGlide() }
        } else if action == 0, type == "up" || type == "left" || type == "right" || type == "menu" {
            endGlide()
        }
    }

    private func beginGlide() {
        guard displayLink == nil, !reduceMotion, !UIAccessibility.isReduceMotionEnabled else { return }
        var ancestor = superview
        while let view = ancestor, !(view is UIScrollView) { ancestor = view.superview }
        guard let scroll = ancestor as? UIScrollView,
              let focus = UIFocusSystem.focusSystem(for: scroll)?.focusedItem as? UIView,
              focus.isDescendant(of: scroll),
              scroll.contentOffset.y < scroll.contentSize.height - scroll.bounds.height else { return }
        scrolling = scroll
        wasScrollEnabled = scroll.isScrollEnabled
        scroll.isScrollEnabled = false
        // RCTEnhancedScrollView separately controls focus-driven deceleration.
        // Keep the handoff still while the display link moves the shelves.
        if scroll.responds(to: NSSelectorFromString("setScrollAnimationEnabled:")),
           scroll.responds(to: NSSelectorFromString("scrollAnimationEnabled")) {
            wasAnimatingFocus = scroll.value(forKey: "scrollAnimationEnabled") as? Bool
            scroll.setValue(false, forKey: "scrollAnimationEnabled")
        }
        lastFrame = CACurrentMediaTime()
        let link = CADisplayLink(target: self, selector: #selector(advance(_:)))
        link.add(to: .main, forMode: .common)
        displayLink = link
    }

    @objc private func advance(_ link: CADisplayLink) {
        guard let scroll = scrolling, window != nil, scroll.window === window,
              !reduceMotion, !UIAccessibility.isReduceMotionEnabled,
              let system = UIFocusSystem.focusSystem(for: scroll) else { endGlide(); return }
        let focus = system.focusedItem as? UIView
        if let focus, !focus.isDescendant(of: scroll) { endGlide(); return }
        let now = link.timestamp
        let seconds = max(0, min(0.04, now - lastFrame))
        lastFrame = now
        let limit = max(0, scroll.contentSize.height - scroll.bounds.height)
        let offset = scroll.contentOffset
        let next = min(limit, offset.y + scroll.bounds.height * 1.1 * seconds)
        if next > offset.y { scroll.setContentOffset(CGPoint(x: offset.x, y: next), animated: false) }
        if now - lastFocusCheck >= 0.1 {
            lastFocusCheck = now
            advanceFocus(in: scroll, system: system, focus: focus)
        }
    }

    private func advanceFocus(in scroll: UIScrollView, system: UIFocusSystem, focus: UIView?) {
        let viewport = scroll.bounds
        let band = viewport.minY + viewport.height * 0.75
        let focusFrame = focus.map { scroll.convert($0.bounds, from: $0) }
        let floor = max(viewport.minY, (focusFrame?.midY ?? viewport.minY - 1) + 1)
        guard floor < band else { return }
        let column = focusFrame?.midX ?? viewport.minX
        var target: UIView?
        var score = CGFloat.infinity
        func visit(_ view: UIView) {
            guard !view.isHidden, view.alpha > 0.01, view.isUserInteractionEnabled else { return }
            let frame = scroll.convert(view.bounds, from: view)
            if view.clipsToBounds && !frame.intersects(viewport) { return }
            if view !== focus, view.canBecomeFocused, viewport.contains(frame), frame.midY >= floor, frame.midY <= band {
                let distance = band - frame.midY + abs(column - frame.midX) * 0.08
                if distance < score { score = distance; target = view }
            }
            for child in view.subviews { visit(child) }
        }
        scroll.subviews.forEach(visit)
        guard let target else { return }
        var ancestor: UIView? = target
        while let view = ancestor {
            if let root = view as? RCTSurfaceHostingProxyRootView {
                root.reactPreferredFocusEnvironments = nil
                root.reactPreferredFocusedView = target
                root.setNeedsFocusUpdate()
                root.updateFocusIfNeeded()
                if root.reactPreferredFocusedView === target { root.reactPreferredFocusedView = nil }
                break
            }
            ancestor = view.superview
        }
        system.requestFocusUpdate(to: target)
        system.updateFocusIfNeeded()
    }

    private func endGlide() {
        displayLink?.invalidate(); displayLink = nil
        if let wasAnimatingFocus { scrolling?.setValue(wasAnimatingFocus, forKey: "scrollAnimationEnabled") }
        wasAnimatingFocus = nil
        scrolling?.isScrollEnabled = wasScrollEnabled
        scrolling = nil
    }
}
#endif
