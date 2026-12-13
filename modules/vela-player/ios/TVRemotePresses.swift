// Wraps UIApplication.sendEvent: once, so the lab trace (TVRemoteTrace) can take each arrow or Select press
// event before and after UIKit dispatches it: an independent witness of the presses the player's press
// scope (TVPressScope) reports. The wrapper uses the same method-wrapping pattern TVTextFields uses for
// UITextField: the original runs exactly once with the same arguments, and every event other than an
// arrow or Select press event passes straight on. Installed by the trace only (TVRemoteTrace.install,
// reached through traceRemote, which the JavaScript calls only with EXPO_PUBLIC_VELA_PLAYER_REMOTE_TRACE=1);
// it changes nothing.
#if os(tvOS)
import ObjectiveC
import UIKit

/// Presses down now, for the trace. Written and read on the main thread.
private final class PressLedger: @unchecked Sendable {
    private let lock = NSLock()
    private var down: Set<ObjectIdentifier> = []

    func began(_ press: ObjectIdentifier) {
        lock.lock(); defer { lock.unlock() }
        down.insert(press)
    }

    func finished(_ press: ObjectIdentifier) {
        lock.lock(); defer { lock.unlock() }
        down.remove(press)
    }

    func clear() {
        lock.lock(); defer { lock.unlock() }
        down.removeAll()
    }

    var pressing: Int {
        lock.lock(); defer { lock.unlock() }
        return down.count
    }
}

/// The trace's after-dispatch step, carried across the original call on the main thread.
private struct AfterDispatch: @unchecked Sendable {
    let run: (() -> Void)?
}

@MainActor
enum TVRemotePresses {
    private static var installed = false
    private static var observer: NSObjectProtocol?
    private(set) static var hooked = false
    nonisolated private static let ledger = PressLedger()
    /// The lab trace: called before dispatch, returns what to run after it; and its line writer.
    static var trace: ((Set<UIPress>) -> () -> Void)?
    static var traceLine: (([String: Any]) -> Void)?

    nonisolated static func now() -> Double {
        (ProcessInfo.processInfo.systemUptime * 1_000_000).rounded() / 1_000
    }

    /// Whether the sendEvent: wrapper is in place.
    @discardableResult
    static func install() -> Bool {
        guard !installed else { return hooked }
        installed = true
        hooked = hookSendEvent()
        observer = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
            ledger.clear()
        }
        return hooked
    }

    /// Presses down now, for the trace.
    static func state() -> [String: Any] {
        ["pressing": ledger.pressing]
    }

    /// The module going away (reload, invalidation): forget presses.
    nonisolated static func reset() {
        ledger.clear()
    }

    private static func hookSendEvent() -> Bool {
        let cls: AnyClass = type(of: UIApplication.shared)
        let selector = #selector(UIApplication.sendEvent(_:))
        guard let inherited = class_getInstanceMethod(cls, selector) else { return false }
        typealias Call = @convention(c) (AnyObject, Selector, UIEvent) -> Void
        let own = ownsMethod(cls, selector)
        let replaced = unsafeBitCast(method_getImplementation(inherited), to: Call.self)
        let superclass: AnyClass? = class_getSuperclass(cls)
        let block: @convention(block) (AnyObject, UIEvent) -> Void = { application, event in
            // Without its own method the class forwards to the superclass's current one, so a later
            // hook there still runs.
            let original: Call
            if !own, let superclass, let current = class_getMethodImplementation(superclass, selector) {
                original = unsafeBitCast(current, to: Call.self)
            } else {
                original = replaced
            }
            guard event.type == .presses, let presses = (event as? UIPressesEvent)?.allPresses,
                  presses.contains(where: { noted($0.type) }) else {
                original(application, selector, event)
                return
            }
            let after = MainActor.assumeIsolated { () -> AfterDispatch in
                note(presses)
                return AfterDispatch(run: trace?(presses))
            }
            original(application, selector, event)
            MainActor.assumeIsolated { after.run?() }
        }
        let implementation = imp_implementationWithBlock(block)
        if own {
            method_setImplementation(inherited, implementation)
        } else if !class_addMethod(cls, selector, implementation, method_getTypeEncoding(inherited)) {
            return false
        }
        return true
    }

    /// Noted before dispatch: which presses are down, for the trace's facts.
    private static func note(_ presses: Set<UIPress>) {
        for press in presses where noted(press.type) {
            switch press.phase {
            case .began: ledger.began(ObjectIdentifier(press))
            case .ended, .cancelled: ledger.finished(ObjectIdentifier(press))
            default: continue
            }
        }
    }

    nonisolated static func ownsMethod(_ cls: AnyClass, _ selector: Selector) -> Bool {
        var count: UInt32 = 0
        guard let methods = class_copyMethodList(cls, &count) else { return false }
        defer { free(methods) }
        for index in 0..<Int(count) where method_getName(methods[index]) == selector { return true }
        return false
    }

    nonisolated static func arrow(_ type: UIPress.PressType) -> Bool {
        type == .upArrow || type == .downArrow || type == .leftArrow || type == .rightArrow
    }

    nonisolated private static func noted(_ type: UIPress.PressType) -> Bool {
        arrow(type) || type == .select
    }
}
#endif
