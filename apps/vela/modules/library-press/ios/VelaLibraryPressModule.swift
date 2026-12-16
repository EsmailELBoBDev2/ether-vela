#if os(tvOS)
import ExpoModulesCore
import UIKit

public final class VelaLibraryPressModule: Module {
    public func definition() -> ModuleDefinition {
        Name("VelaLibraryPress")
        View(LibraryPressScope.self) {
            Events("onDirectionPress")
            Prop("enabled") { (view: LibraryPressScope, enabled: Bool) in
                view.observer.isEnabled = enabled
            }
        }
    }
}

final class LibraryPressScope: ExpoView {
    let onDirectionPress = EventDispatcher()
    let observer = LibraryDirectionObserver()

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        observer.isEnabled = false
        observer.report = { [weak self] in self?.onDirectionPress($0) }
        addGestureRecognizer(observer)
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil { observer.cancelPresses() }
    }

    override func shouldUpdateFocus(in context: UIFocusUpdateContext) -> Bool {
        // Directional focus search cannot enter the strip. JS requests its target directly after
        // checking a press's origin. Programmatic focus updates have no directional heading.
        if observer.isEnabled, !context.focusHeading.isEmpty,
           isInStrip(context.nextFocusedItem), !isInStrip(context.previouslyFocusedItem) {
            return false
        }
        return super.shouldUpdateFocus(in: context)
    }

    private func isInStrip(_ item: UIFocusItem?) -> Bool {
        var view = item as? UIView
        while let current = view, current !== self {
            if current.accessibilityIdentifier == "vela-library-letter-strip" { return true }
            view = current.superview
        }
        return false
    }
}

final class LibraryDirectionObserver: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private struct Press {
        let id: Int
        let direction: String
        let origin: [String: Any]?
    }

    private var active: [ObjectIdentifier: Press] = [:]
    private var serial = 0
    var report: (([String: Any]) -> Void)?

    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        requiresExclusiveTouchType = false
        allowedTouchTypes = []
        allowedPressTypes = [.upArrow, .downArrow, .leftArrow, .rightArrow].map {
            NSNumber(value: ($0 as UIPress.PressType).rawValue)
        }
        delegate = self
        NotificationCenter.default.addObserver(self, selector: #selector(cancelPresses),
            name: UIApplication.willResignActiveNotification, object: nil)
    }

    override func canPrevent(_ other: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by other: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        for press in presses {
            let key = ObjectIdentifier(press)
            if let known = active[key] {
                emit(known, phase: "repeat")
                continue
            }
            guard let direction = direction(of: press.type) else { continue }
            serial += 1
            let known = Press(id: serial, direction: direction, origin: cardOrigin(press.responder))
            active[key] = known
            emit(known, phase: "began")
        }
    }

    override func pressesChanged(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        // UIKit can also repeat focus moves internally without delivering another press callback.
        // The focus boundary covers those moves.
        for press in presses {
            if let known = active[ObjectIdentifier(press)] { emit(known, phase: "repeat") }
        }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent) { finish(presses, phase: "ended") }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent) { finish(presses, phase: "cancelled") }

    override func reset() {
        cancelPresses()
        super.reset()
    }

    @objc func cancelPresses() {
        let lost = active.values
        active.removeAll()
        for press in lost { emit(press, phase: "cancelled") }
    }

    private func finish(_ presses: Set<UIPress>, phase: String) {
        for press in presses {
            if let known = active.removeValue(forKey: ObjectIdentifier(press)) { emit(known, phase: phase) }
        }
    }

    private func emit(_ press: Press, phase: String) {
        var payload: [String: Any] = ["id": press.id, "direction": press.direction, "phase": phase]
        if let origin = press.origin { payload["origin"] = origin }
        report?(payload)
    }

    private func direction(of type: UIPress.PressType) -> String? {
        switch type {
        case .upArrow: return "up"
        case .downArrow: return "down"
        case .leftArrow: return "left"
        case .rightArrow: return "right"
        default: return nil
        }
    }

    private func cardOrigin(_ responder: UIResponder?) -> [String: Any]? {
        var current = responder
        while let target = current, target !== view {
            if let card = target as? UIView, let identifier = card.accessibilityIdentifier,
               identifier.hasPrefix("vela-library-position:") {
                let parts = identifier.split(separator: ":")
                guard parts.count == 4, let index = Int(parts[1]), let columns = Int(parts[2]),
                      let total = Int(parts[3]) else { return nil }
                return ["index": index, "columns": columns, "total": total,
                        "rtl": card.effectiveUserInterfaceLayoutDirection == .rightToLeft]
            }
            current = (target as? UIView)?.superview ?? target.next
        }
        return nil
    }
}
#endif
