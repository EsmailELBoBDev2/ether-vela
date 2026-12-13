// Apple TV: the player's press scope. The host renders it as the native ancestor of the player's picture
// and controls (packages/skin/src/widgets/player/chrome.tsx), so every remote press that begins inside the
// player passes its recognizers. They only watch: they note, for each press, when it began, ended or was
// cancelled, and the view it began on. Nothing reads these facts to decide anything yet;
// the lab trace (TVRemoteTrace) logs them beside the sendEvent: hook's lines so the two can be compared.
#if os(tvOS)
import ExpoModulesCore
import UIKit

/// One remote press's phase, as the scope's recognizer saw it. `id` is assigned when the press begins and
/// is the same for its end; `origin` is the identifier of the view it began on; `at` is the press's own
/// UIPress timestamp in milliseconds of system uptime.
struct TVPressFact {
    let id: Int
    let type: String
    let phase: String
    let origin: String
    let at: Double
}

/// Observes the presses that reach its view and never takes part in them.
///
/// It must stay passive, or it would start eating presses for the whole player:
/// - `cancelsTouchesInView = false`, `delaysTouchesBegan = false`, `delaysTouchesEnded = false`. In UIKit
///   these three cover presses as well as touches (UIGestureRecognizer.h); `delaysTouchesEnded` defaults to
///   true, which would hold every press's end back until this recognizer fails.
/// - It recognizes simultaneously with every other recognizer and neither prevents nor can be prevented by one.
/// - It never sets its own state (UIKit resets it once its presses are over). Moving it to began or
///   recognized would cancel presses in the player's views.
/// Changing any of these makes UIKit delay or cancel presses meant for the player.
final class TVPressRecognizer: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private struct Down {
        let id: Int
        let type: String
        let origin: String
    }

    /// Presses that began inside the scope and have not ended or been cancelled.
    private var down: [ObjectIdentifier: Down] = [:]
    private static var count = 0
    var onFact: ((TVPressFact, UIPress) -> Void)?
    /// Lab trace only: the recognizer was reset with this many presses still listed.
    var onReset: ((Int) -> Void)?

    init(types: [UIPress.PressType]) {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        requiresExclusiveTouchType = false
        allowedTouchTypes = []
        allowedPressTypes = types.map { NSNumber(value: $0.rawValue) }
        delegate = self
    }

    /// Presses inside the scope that are down now.
    var pressing: Int { down.count }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        for press in presses {
            Self.count += 1
            let known = Down(id: Self.count, type: Self.name(press.type), origin: Self.identifier(press.responder))
            down[ObjectIdentifier(press)] = known
            report(known, phase: "began", press)
        }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        finish(presses, phase: "ended")
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        finish(presses, phase: "cancelled")
    }

    /// UIKit is done with this recognizer's presses. One still listed was never reported as over.
    override func reset() {
        onReset?(down.count)
        super.reset()
        forget()
    }

    /// Forgets every press without reporting it (reset, the scope leaving its window, resigning active).
    func forget() {
        down.removeAll()
    }

    private func finish(_ presses: Set<UIPress>, phase: String) {
        for press in presses {
            guard let known = down.removeValue(forKey: ObjectIdentifier(press)) else { continue }
            report(known, phase: phase, press)
        }
    }

    private func report(_ known: Down, phase: String, _ press: UIPress) {
        let at = (press.timestamp * 1_000_000).rounded() / 1_000
        onFact?(TVPressFact(id: known.id, type: known.type, phase: phase, origin: known.origin, at: at), press)
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }

    static func name(_ type: UIPress.PressType) -> String {
        switch type {
        case .upArrow: return "up"
        case .downArrow: return "down"
        case .leftArrow: return "left"
        case .rightArrow: return "right"
        case .select: return "select"
        case .menu: return "menu"
        case .playPause: return "playPause"
        default: return "type\(type.rawValue)"
        }
    }

    /// The responder's accessibility identifier, or its nearest ancestor's; `none` without one.
    static func identifier(_ responder: UIResponder?) -> String {
        var ancestor = responder as? UIView
        while let current = ancestor {
            if let id = current.accessibilityIdentifier, !id.isEmpty { return id }
            ancestor = current.superview
        }
        return "none"
    }
}

/// The player's press scope view: a plain container holding the recognizers.
final class TVPressScope: ExpoView {
    /// Lab trace only (TVRemoteTrace): every fact of every scope, with the press it came from.
    @MainActor static var trace: ((TVPressFact, UIPress, UIGestureRecognizer) -> Void)?
    @MainActor static var traceReset: ((UIGestureRecognizer, Int) -> Void)?
    /// Menu has a recognizer of its own: UIKit resets a recognizer that sees a Menu press end, and a
    /// recognizer that is reset hears nothing more of the other presses it was following.
    private let recognizers = [
        TVPressRecognizer(types: [.upArrow, .downArrow, .leftArrow, .rightArrow, .select, .playPause]),
        TVPressRecognizer(types: [.menu]),
    ]
    private var resign: NSObjectProtocol?

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        for recognizer in recognizers {
            recognizer.onFact = { [weak recognizer] fact, press in
                MainActor.assumeIsolated {
                    guard let recognizer else { return }
                    TVPressScope.trace?(fact, press, recognizer)
                }
            }
            recognizer.onReset = { [weak recognizer] listed in
                MainActor.assumeIsolated {
                    guard let recognizer else { return }
                    TVPressScope.traceReset?(recognizer, listed)
                }
            }
            addGestureRecognizer(recognizer)
        }
        // No press survives resigning active (one interrupted by sleep or Control Center may never end).
        resign = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { [weak self] _ in
            MainActor.assumeIsolated { self?.recognizers.forEach { $0.forget() } }
        }
    }

    deinit {
        if let resign { NotificationCenter.default.removeObserver(resign) }
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil { recognizers.forEach { $0.forget() } }
    }
}
#endif
