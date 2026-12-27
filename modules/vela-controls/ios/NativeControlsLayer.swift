import ExpoModulesCore
import UIKit

final class NativeControlsLayer: ExpoView {
    private var shown = false
    var armed = false
    var still = false
    var diagnostics = false

    #if os(tvOS)
    private lazy var listener = ControlsWakeRecognizer { [weak self] press in
        guard let self, self.armed, self.alpha < 1 || self.isHidden else { return }
        self.paint(true, instant: true)
        if self.diagnostics {
            CATransaction.begin()
            CATransaction.setCompletionBlock {
                print("Vela native controls key \(Int(press.timestamp * 1000)) drawn \(Int(ProcessInfo.processInfo.systemUptime * 1000))")
            }
            CATransaction.commit()
        }
    }
    #endif

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        isHidden = true
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        #if os(tvOS)
        if let view = listener.view { view.removeGestureRecognizer(listener) }
        window?.addGestureRecognizer(listener)
        #endif
    }

    deinit {
        #if os(tvOS)
        MainActor.assumeIsolated { listener.view?.removeGestureRecognizer(listener) }
        #endif
    }

    func show(_ value: Bool) {
        shown = value
        paint(value, instant: value)
    }

    private func paint(_ value: Bool, instant: Bool) {
        if value && !isHidden && alpha == 1 { return }
        layer.removeAllAnimations()
        if value { isHidden = false }
        accessibilityElementsHidden = !value
        isUserInteractionEnabled = value
        if instant || still {
            alpha = value ? 1 : 0
            isHidden = !value
        } else {
            UIView.animate(withDuration: 0.42, delay: 0, options: [.beginFromCurrentState, .curveEaseOut]) {
                self.alpha = 0
            } completion: { finished in
                if finished && !self.shown { self.isHidden = true }
            }
        }
    }
}

#if os(tvOS)
private final class ControlsWakeRecognizer: UIGestureRecognizer {
    private let wake: (UIPress) -> Void

    init(wake: @escaping (UIPress) -> Void) {
        self.wake = wake
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        allowedTouchTypes = []
        let types: [UIPress.PressType] = [.upArrow, .downArrow, .leftArrow, .rightArrow, .select, .playPause]
        allowedPressTypes = types.map { NSNumber(value: $0.rawValue) }
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        if let press = presses.first { wake(press) }
        state = .failed
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }
}
#endif
