// Lab trace of Apple TV remote presses, installed only by builds with
// EXPO_PUBLIC_VELA_PLAYER_REMOTE_TRACE=1 (the JavaScript calls traceRemote). Nothing of it exists otherwise.
// It hooks nothing: it logs the player's press scope (its facts, resets, responder ends and focus
// requests) and observes two public notifications, React Native's press publish and focus updates.
// Every line is `[vela-player-remote] {json}` with "src":"native" and `at` in milliseconds of
// ProcessInfo.systemUptime, the clock of UIPress.timestamp; remoteTraceClock gives the JavaScript the same.
// The input path only captures values; JSON and logging run on a utility queue.
#if os(tvOS)
import UIKit
import os

private let traceLog = Logger(subsystem: "app.ether.vela", category: "remote")
private let traceQueue = DispatchQueue(label: "app.ether.vela.remote-trace", qos: .utility)

private func traceMilliseconds(_ seconds: TimeInterval) -> Double {
    (seconds * 1_000_000).rounded() / 1_000
}

/// Values captured on the input path (strings, numbers, Booleans and string arrays only).
private struct TraceEntry: @unchecked Sendable {
    let fields: [String: Any]
}

private func trace(_ fields: [String: Any]) {
    var fields = fields
    if fields["at"] == nil { fields["at"] = traceMilliseconds(ProcessInfo.processInfo.systemUptime) }
    let entry = TraceEntry(fields: fields)
    traceQueue.async {
        var fields = entry.fields
        fields["src"] = "native"
        guard JSONSerialization.isValidJSONObject(fields),
              let data = try? JSONSerialization.data(withJSONObject: fields, options: [.sortedKeys]),
              let json = String(data: data, encoding: .utf8) else { return }
        traceLog.notice("[vela-player-remote] \(json, privacy: .public)")
    }
}

@MainActor
enum TVRemoteTrace {
    private static var installed = false
    private static var observers: [NSObjectProtocol] = []

    nonisolated static func now() -> Double {
        traceMilliseconds(ProcessInfo.processInfo.systemUptime)
    }

    static func install() {
        guard !installed else { return }
        installed = true
        let center = NotificationCenter.default
        // RCTTVNavigationEventNotificationName: what React Native's press publisher posts.
        observers.append(center.addObserver(forName: Notification.Name("RCTTVNavigationEventNotification"), object: nil, queue: nil) { note in
            published(note.object as? [String: Any])
        })
        observers.append(center.addObserver(forName: UIFocusSystem.didUpdateNotification, object: nil, queue: .main) { note in
            MainActor.assumeIsolated {
                focusUpdated(note.userInfo?[UIFocusSystem.focusUpdateContextUserInfoKey] as? UIFocusUpdateContext)
            }
        })
        // The player's press scopes (TVPressScope): their recognizers' facts, resets, responder ends and requests.
        TVPressScope.trace = { fact, press, recognizer in scopeFact(fact, press, recognizer) }
        TVPressScope.traceReset = { recognizer, listed in
            let menu = recognizer.allowedPressTypes.contains(NSNumber(value: UIPress.PressType.menu.rawValue))
            trace(["ev": "scope-reset", "listed": listed, "state": stateName(recognizer.state), "recognizer": menu ? "menu" : "keys"])
        }
        TVPressScope.traceResponder = { presses, phase in
            for press in presses {
                trace(["ev": "scope-responder", "press": TVPressRecognizer.name(press.type), "phase": phase,
                       "pressAt": (press.timestamp * 1_000_000).rounded() / 1_000])
            }
        }
        TVPressScope.traceRequest = { target, result, pressing, lost in
            trace(["ev": "focus-request", "target": target, "result": result, "pressing": pressing, "lost": lost])
        }
        // The Menu claim (TVPressClaim.swift): each record as it changes, and its counters on screen (the
        // device console is not always readable where a build is tried).
        TVArrowClaim.shared.trace = { fields in trace(fields) }
        TVClaimLedger.shared.trace = { record, event in
            // Per press: its object, the remote kind when UIKit says (a keyboard-class device sets `key`), the
            // scope and generation, the recognizers asked, ownership, focus, removals and React Native's Menu
            // events (the JavaScript side logs its decision as js-claim / js-menu with the same claimId).
            trace(["ev": "claim", "event": event, "serial": record.serial, "owned": record.owned, "claimId": record.id,
                   "generation": record.generation, "scope": record.scope, "askers": record.askers.sorted(),
                   "terminal": record.terminal ?? "", "terminals": record.terminals, "removals": record.removals,
                   "publishes": record.publishes, "pressAt": (record.began * 1_000_000).rounded() / 1_000,
                   "pressObject": String(UInt(bitPattern: ObjectIdentifier(record.press).hashValue), radix: 16),
                   "remote": record.press.key == nil ? "remote" : "keyboard", "focus": focusedItem()])
        }
        TVClaimLedger.shared.counters = { text in
            trace(["ev": "claim-counters", "text": text])
            showCounters(text)
        }
        trace(["ev": "installed", "pressScope": true])
    }

    private static var countersLabel: UILabel?

    /// The claim counters in a corner of the key window, above everything (lab builds only).
    private static func showCounters(_ text: String) {
        guard let window = windows().first(where: \.isKeyWindow) ?? windows().first else { return }
        let label = countersLabel ?? {
            let label = UILabel()
            label.font = .monospacedSystemFont(ofSize: 22, weight: .regular)
            label.textColor = .white
            label.backgroundColor = UIColor.black.withAlphaComponent(0.6)
            label.numberOfLines = 0
            label.isUserInteractionEnabled = false
            countersLabel = label
            return label
        }()
        if label.window !== window { window.addSubview(label) }
        window.bringSubviewToFront(label)
        label.text = text
        let size = label.sizeThatFits(CGSize(width: window.bounds.width - 80, height: 200))
        label.frame = CGRect(x: 40, y: 20, width: size.width, height: size.height)
    }

    /// A press scope fact, logged as `ingress-scope` (pressId is the scope's own id); `before.at` is when
    /// the recognizer saw it, `pressAt` the press's own timestamp.
    private static func scopeFact(_ fact: TVPressFact, _ press: UIPress, _ recognizer: UIGestureRecognizer) {
        trace([
            "ev": "ingress-scope",
            "pressId": fact.id,
            "press": fact.type,
            "phase": fact.phase,
            "pressAt": fact.at,
            "origin": fact.origin,
            "scope": fact.scope,
            "state": stateName(recognizer.state),
            "before": ["at": now(), "responder": describe(press.responder), "focus": focusedItem()],
        ])
    }

    // MARK: Publish and focus

    nonisolated private static func published(_ payload: [String: Any]?) {
        guard let payload, let type = payload["eventType"] as? String, type != "pan" else { return }
        var fields: [String: Any] = ["ev": "publish", "type": type, "mainThread": Thread.isMainThread]
        if let action = payload["eventKeyAction"] as? NSNumber { fields["keyAction"] = action }
        if let focus = payload["focus"] as? String { fields["focus"] = focus }
        trace(fields)
    }

    private static func focusUpdated(_ context: UIFocusUpdateContext?) {
        guard let context else { return }
        var heading: [String] = []
        if context.focusHeading.contains(.up) { heading.append("up") }
        if context.focusHeading.contains(.down) { heading.append("down") }
        if context.focusHeading.contains(.left) { heading.append("left") }
        if context.focusHeading.contains(.right) { heading.append("right") }
        trace([
            "ev": "focus",
            "from": describe(context.previouslyFocusedItem as AnyObject?),
            "to": describe(context.nextFocusedItem as AnyObject?),
            "heading": heading,
        ])
    }

    // MARK: Descriptions

    private static func windows() -> [UIWindow] {
        UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows)
    }

    private static func focusedItem() -> String {
        let window = windows().first(where: \.isKeyWindow)
        return describe(window.flatMap { UIFocusSystem.focusSystem(for: $0)?.focusedItem } as AnyObject?)
    }

    private static func describe(_ item: AnyObject?) -> String {
        guard let item else { return "none" }
        if let view = item as? UIView {
            let id = view.accessibilityIdentifier.flatMap { $0.isEmpty ? nil : $0 } ?? "<\(String(describing: type(of: view)))>"
            return view.window == nil ? "\(id) (detached)" : id
        }
        return "<\(String(describing: type(of: item)))>"
    }

    static func stateName(_ state: UIGestureRecognizer.State) -> String {
        switch state {
        case .possible: return "possible"
        case .began: return "began"
        case .changed: return "changed"
        case .ended: return "ended"
        case .cancelled: return "cancelled"
        case .failed: return "failed"
        @unknown default: return "state\(state.rawValue)"
        }
    }
}
#endif
