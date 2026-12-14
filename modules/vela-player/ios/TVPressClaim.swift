// Apple TV: which Menu presses the watch screen's player owns. A press is owned or not once, when it begins,
// and stays so to its end: an owned press reaches JavaScript only as identified facts (began, then exactly one
// of ended, cancelled or interrupted), never as the screen's removal or React Native's Menu event; a press
// that is not owned keeps today's path untouched.
//
// JavaScript arms a generation for a player's press scope (`arm`); native confirms it on the press fact stream
// (`armed`, or `unarmed` when the scope has no protected screen around it) and binds it to the screen that
// encloses that scope. Arming waits until the scope is in a window and the fact stream has its emitter, so
// JavaScript always hears the generation native owns presses for. A press is owned when it begins on that screen while the generation is armed, the fact
// stream has a listener, the scope is in a window and the app is active. Whichever recognizer is asked about
// the press first decides (the screen's Menu recognizer, React Native's, the scope's or the claim's own
// observer); the others read the same answer. UIKit reuses one UIPress object for later presses of the same
// key, so a press is the object together with the timestamp it began with.
//
// Each press is decided once, at its terminal, and nothing later revisits it. An owned press whose generation
// is still armed gets its terminal fact (JavaScript keeps listening until its `disarmed` answer, which comes
// after any fact sent before it, so the fact is heard). An owned `ended` press whose generation was disarmed
// gets the screen's removal instead, on the screen it began on, while that screen is in a window and still
// takes Menu, unless a newer generation is armed there: a press begun for a player that is gone never acts on
// its replacement. A press not owned whose screen took it but sent no removal (its tap was cancelled, as when
// an arrow is pressed while Menu is down) gets that removal from here, so it acts once like any other.
//
// The dependency patches reach this class by its Objective-C name (VelaPressClaim); without it every press is
// not owned. Nothing here is armed until JavaScript asks.
#if os(tvOS)
import UIKit

/// What the react-native-screens patch adds to its screen view (RNSScreen.mm), called by selector.
@objc protocol VelaClaimScreen {
    /// The screen takes Menu itself (a modal whose removal JavaScript prevents): only then is a press owned.
    func velaClaimsMenu() -> Bool
    /// The removal Menu gives on that screen today (the prevented-removal event), for an owned press whose
    /// fact nobody can hear.
    func velaDismissUnclaimed()
}

/// Entry points for the dependency patches and the module.
@objc(VelaPressClaim)
final class TVPressClaim: NSObject {
    /// Whether this press is owned (decided by the first recognizer asked, the same answer after). `asker` is
    /// for the lab counters only.
    @objc(velaClaimsPress:asker:)
    static func claims(_ press: UIPress, asker: String) -> Bool {
        MainActor.assumeIsolated { TVClaimLedger.shared.decide(press, asker: asker)?.owned ?? false }
    }

    /// The screen's Menu recognizer completed a tap; `claimed` is the answer it got for its press, so it sent
    /// the removal only when false (lab counters).
    @objc(velaScreenTapped:claimed:)
    static func screenTapped(_ screen: UIView, claimed: Bool) {
        MainActor.assumeIsolated { TVClaimLedger.shared.screenTapped(screen, claimed: claimed) }
    }

    /// React Native published a Menu event (lab counters).
    @objc(velaPublishedMenu)
    static func publishedMenu() {
        MainActor.assumeIsolated { TVClaimLedger.shared.publishedMenu() }
    }
}

/// One Menu press as the claim saw it, owned or not.
@MainActor
final class TVClaimRecord {
    /// Every Menu press gets one (lab counters); `id` only an owned one (the id its facts carry).
    let serial: Int
    let press: UIPress
    let began: TimeInterval
    let owned: Bool
    let id: Int
    let generation: Int
    let scope: String
    weak var screen: UIView?
    var askers: Set<String> = []
    var beganSent = false
    /// The press's terminal phase (owned presses): ended, cancelled or interrupted.
    var terminal: String?
    var terminals = 0
    var sent = false
    /// The removal this press caused: by the screen's own recognizer (not owned), or performed for an owned
    /// press nobody heard (`fallbacks`).
    var removals = 0
    var fallbacks = 0
    var publishes = 0

    init(serial: Int, press: UIPress, owned: Bool, id: Int, generation: Int, scope: String, screen: UIView?) {
        self.serial = serial
        self.press = press
        began = press.timestamp
        self.owned = owned
        self.id = id
        self.generation = generation
        self.scope = scope
        self.screen = screen
    }
}

/// A passive Menu recognizer on an armed screen: it hears every phase of the presses that begin on the screen
/// and takes part in none (TVPressRecognizer's settings). Owned presses get their facts from it.
final class TVClaimObserver: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private var listed: [ObjectIdentifier: UIPress] = [:]
    /// The generation this observer was added for: its resets interrupt only that generation's presses.
    var generation = 0

    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        requiresExclusiveTouchType = false
        allowedTouchTypes = []
        allowedPressTypes = [NSNumber(value: UIPress.PressType.menu.rawValue)]
        delegate = self
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldReceive press: UIPress) -> Bool {
        MainActor.assumeIsolated { _ = TVClaimLedger.shared.decide(press, asker: "observer") }
        return true
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent) {
        for press in presses {
            listed[ObjectIdentifier(press)] = press
            MainActor.assumeIsolated { TVClaimLedger.shared.began(press) }
        }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent) { finish(presses, "ended") }
    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent) { finish(presses, "cancelled") }

    private func finish(_ presses: Set<UIPress>, _ phase: String) {
        for press in presses where listed.removeValue(forKey: ObjectIdentifier(press)) != nil {
            MainActor.assumeIsolated { TVClaimLedger.shared.finished(press, phase: phase) }
        }
    }

    /// UIKit reset the recognizer with presses still listed: their end will not reach it.
    override func reset() {
        let lost = Array(listed.values)
        listed.removeAll()
        super.reset()
        MainActor.assumeIsolated { TVClaimLedger.shared.lost(lost, generation: generation) }
    }

    override func canPrevent(_ preventedGestureRecognizer: UIGestureRecognizer) -> Bool { false }
    override func canBePrevented(by preventingGestureRecognizer: UIGestureRecognizer) -> Bool { false }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                           shouldRecognizeSimultaneouslyWith otherGestureRecognizer: UIGestureRecognizer) -> Bool {
        true
    }
}

@MainActor
final class TVClaimLedger {
    static let shared = TVClaimLedger()

    /// An armed generation: a player's scope token on the screen around it.
    @MainActor
    private final class Arm {
        let generation: Int
        /// JavaScript's number for this arming: its answers carry it.
        let request: Int
        let scope: String
        weak var scopeView: UIView?
        weak var screen: UIView?
        let observer = TVClaimObserver()
        /// Takes new presses; false after `disarm`.
        var live = true

        init(generation: Int, request: Int, scope: String, scopeView: UIView, screen: UIView) {
            self.generation = generation
            observer.generation = generation
            self.request = request
            self.scope = scope
            self.scopeView = scopeView
            self.screen = screen
        }
    }

    private var arms: [Arm] = []
    /// Arming requests whose scope is not in a window yet, or that came before the stream's emitter.
    private var waiting: [(token: String, request: Int)] = []
    private var generations = 0
    private var serials = 0
    private var ids = 0
    /// The current record of each UIPress object (UIKit reuses the object: a new began replaces it).
    private var records: [ObjectIdentifier: TVClaimRecord] = [:]
    /// The latest records (lab counters).
    private var recent: [TVClaimRecord] = []
    /// The record the screen's Menu recognizer was last asked about, per screen: its tap handler has no press.
    private var screenLast: [ObjectIdentifier: TVClaimRecord] = [:]
    private var lastMenu: TVClaimRecord?
    /// Resets of the observer that listed a Menu press (lab counters).
    private(set) var resetsListingMenu = 0
    private var resign: NSObjectProtocol?

    /// Lab trace only (TVRemoteTrace): each record when it changes, and the counters' text.
    var trace: ((TVClaimRecord, String) -> Void)?
    var counters: ((String) -> Void)?

    private init() {
        // No press survives resigning active (one interrupted by sleep or Control Center may never end).
        resign = NotificationCenter.default.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { TVClaimLedger.shared.interruptAll { _ in true } }
        }
    }

    // MARK: Arming (JavaScript, through the module)

    /// Arms a new generation for the scope with this token, on the screen around it. Answered on the fact
    /// stream, with JavaScript's `request` number as the fact's id: `armed` (with its generation) or `unarmed`
    /// (no protected screen around the scope). JavaScript mounts the player before its scope view reaches a
    /// window, and may arm before the module has set the stream's emitter, so a request waits for both
    /// (`retryWaiting`): an answer nobody could hear would leave native owning presses for a generation
    /// JavaScript does not know.
    func arm(_ token: String, request: Int) {
        guard TVPressScope.live(token) != nil, TVPressScope.emit != nil else {
            waiting.append((token, request))
            return
        }
        attach(token, request)
    }

    /// A scope view entered a window or got its token, or the stream got its emitter: waiting requests that
    /// can be answered now are.
    func retryWaiting() {
        guard TVPressScope.emit != nil else { return }
        let ready = waiting.filter { TVPressScope.live($0.token) != nil }
        waiting.removeAll { entry in ready.contains { $0.request == entry.request } }
        for entry in ready { attach(entry.token, entry.request) }
    }

    private func attach(_ token: String, _ request: Int) {
        guard let scopeView = TVPressScope.live(token), let screen = Self.screen(around: scopeView) else {
            emit(TVPressFact(id: request, type: "claim", phase: "unarmed", origin: "none", at: Self.now(), scope: token))
            return
        }
        generations += 1
        let arm = Arm(generation: generations, request: request, scope: token, scopeView: scopeView, screen: screen)
        screen.addGestureRecognizer(arm.observer)
        arms.append(arm)
        emit(TVPressFact(id: request, type: "claim", phase: "armed", origin: "none", at: Self.now(), scope: token, claim: arm.generation))
        report()
    }

    /// Stops new claims for the generation armed with `request`, answered `disarmed` (with that generation, or
    /// 0 when it was never armed). A press it owns that ends after this is decided by `terminate`.
    func disarm(_ token: String, request: Int) {
        waiting.removeAll { $0.request == request }
        let arm = arms.first { $0.live && $0.scope == token && $0.request == request }
        arm?.live = false
        emit(TVPressFact(id: request, type: "claim", phase: "disarmed", origin: "none", at: Self.now(), scope: token, claim: arm?.generation ?? 0))
        retireIdle()
        report()
    }

    /// The fact stream lost its last listener: every generation retires. Facts already sent are not revisited.
    func emitterGone() {
        waiting.removeAll()
        for arm in arms { arm.live = false }
        retireIdle()
        report()
    }

    /// A press scope left its window: owned presses whose screen has gone are interrupted.
    func scopeLeft() {
        interruptAll { $0.screen?.window == nil }
    }

    // MARK: Presses

    /// The record of a Menu press, made by the first recognizer asked at its began.
    func decide(_ press: UIPress, asker: String) -> TVClaimRecord? {
        guard press.type == .menu else { return nil }
        let key = ObjectIdentifier(press)
        if let record = records[key], record.began == press.timestamp {
            record.askers.insert(asker)
            if asker == "screen", let screen = record.screen ?? Self.screen(around: press) { screenLast[ObjectIdentifier(screen)] = record }
            return record
        }
        guard press.phase == .began else { return nil }
        // The object came back for a new press: the one it carried before cannot end any more.
        if let old = records[key], old.owned, old.terminal == nil { terminate(old, "interrupted") }
        serials += 1
        let screen = Self.screen(around: press)
        let arm = screen.flatMap { screen in arms.last { $0.live && $0.screen === screen } }
        var owned = false
        if let arm, let screen, arm.scopeView?.window != nil, TVPressScope.emit != nil,
           UIApplication.shared.applicationState == .active,
           (screen as AnyObject).velaClaimsMenu?() == true {
            owned = true
        }
        if owned { ids += 1 }
        prune()
        let record = TVClaimRecord(serial: serials, press: press, owned: owned, id: owned ? ids : 0,
                                   generation: owned ? arm?.generation ?? 0 : 0, scope: arm?.scope ?? "", screen: screen)
        record.askers.insert(asker)
        records[key] = record
        lastMenu = record
        if asker == "screen", let screen { screenLast[ObjectIdentifier(screen)] = record }
        recent = Array((recent + [record]).suffix(64))
        traceRecord(record, "decided")
        report()
        return record
    }

    func began(_ press: UIPress) {
        guard let record = records[ObjectIdentifier(press)], record.owned, !record.beganSent, record.terminal == nil else { return }
        record.beganSent = true
        if let arm = arm(record.generation), arm.live, TVPressScope.emit != nil {
            emit(fact(record, "began"))
        }
    }

    /// A Menu press ended or was cancelled, as the claim's observer or the player's scope saw it (either may
    /// see it first; the second changes nothing).
    /// A press's end, from the observer or the scope (either may come first; a press's timestamp is its
    /// latest phase's, so the record is found by the object, which a new press replaces at its began).
    func finished(_ press: UIPress, phase: String) {
        guard let record = records[ObjectIdentifier(press)] else { return }
        if record.owned {
            if record.terminal == nil { terminate(record, phase) }
            return
        }
        // Not owned: the screen sends this press's removal when its tap completes, which is after the press's
        // end. One main-queue turn later, a press the screen took that got neither a removal nor React Native's
        // Menu event had its tap cancelled: it gets the removal from here.
        guard phase == "ended", record.terminal == nil, record.askers.contains("screen") else { return }
        record.terminal = "ended"
        let serial = record.serial
        DispatchQueue.main.async {
            MainActor.assumeIsolated { TVClaimLedger.shared.deliverUnowned(serial) }
        }
    }

    private func deliverUnowned(_ serial: Int) {
        guard let record = records.values.first(where: { $0.serial == serial }),
              record.removals == 0, record.publishes == 0 else { return }
        fallback(record)
        report()
    }

    /// The observer of `generation` was reset with these presses listed: that generation's presses among them
    /// cannot end any more.
    func lost(_ presses: [UIPress], generation: Int) {
        guard !presses.isEmpty else { return }
        resetsListingMenu += 1
        for press in presses {
            guard let record = records[ObjectIdentifier(press)], record.owned, record.generation == generation,
                  record.terminal == nil else { continue }
            terminate(record, "interrupted")
        }
        report()
    }

    func screenTapped(_ screen: UIView, claimed: Bool) {
        guard let record = screenLast[ObjectIdentifier(screen)] else { return }
        if !claimed { record.removals += 1 }
        traceRecord(record, claimed ? "tap-claimed" : "tap-removal")
        report()
    }

    func publishedMenu() {
        guard let record = lastMenu else { return }
        record.publishes += 1
        traceRecord(record, "published")
        report()
    }

    // MARK: Private

    private func arm(_ generation: Int) -> Arm? { arms.first { $0.generation == generation } }

    /// An owned press's terminal, decided once: nothing when a newer generation is armed on its screen (a
    /// player that replaced the one it began for); else its fact while its generation is armed; else, for an
    /// `ended` press, the removal on its screen.
    private func terminate(_ record: TVClaimRecord, _ phase: String) {
        record.terminal = phase
        record.terminals += 1
        if arms.contains(where: { $0.live && $0.generation > record.generation && $0.screen === record.screen }) {
            record.screen = nil
            traceRecord(record, "dropped-successor")
        } else if let arm = arm(record.generation), arm.live, TVPressScope.emit != nil {
            record.sent = true
            emit(fact(record, phase))
        } else if phase == "ended" {
            fallback(record)
        }
        traceRecord(record, phase)
        retireIdle()
        report()
    }

    /// The removal for a press nothing else delivers: on its own screen only, once, while that screen is in a
    /// window and takes Menu.
    private func fallback(_ record: TVClaimRecord) {
        guard let screen = record.screen else { return }
        record.screen = nil
        guard screen.window != nil, (screen as AnyObject).velaClaimsMenu?() == true else {
            traceRecord(record, "fallback-dropped")
            return
        }
        record.fallbacks += 1
        traceRecord(record, "fallback")
        (screen as AnyObject).velaDismissUnclaimed?()
    }

    private func interruptAll(_ which: (TVClaimRecord) -> Bool) {
        for record in Array(records.values) where record.owned && record.terminal == nil && which(record) {
            terminate(record, "interrupted")
        }
    }

    /// Removes the observers of generations that are disarmed and have no press left to finish.
    private func retireIdle() {
        let open = Set(records.values.filter { $0.owned && $0.terminal == nil }.map(\.generation))
        for arm in arms where !arm.live && !open.contains(arm.generation) {
            arm.observer.view?.removeGestureRecognizer(arm.observer)
        }
        arms.removeAll { !$0.live && !open.contains($0.generation) }
    }

    /// Keeps the records bounded: a finished record is kept a while for the screen's tap, which comes after the
    /// press's end, then dropped (UIKit reuses UIPress objects, so this rarely holds more than a few).
    private func prune() {
        let now = ProcessInfo.processInfo.systemUptime
        records = records.filter { $0.value.terminal == nil || now - $0.value.began < 30 }
        screenLast = screenLast.filter { $0.value.screen != nil && now - $0.value.began < 30 }
    }

    private func fact(_ record: TVClaimRecord, _ phase: String) -> TVPressFact {
        TVPressFact(id: record.id, type: "claim", phase: phase, origin: "none",
                    at: (record.press.timestamp * 1_000_000).rounded() / 1_000, scope: record.scope, claim: record.generation)
    }

    private func emit(_ fact: TVPressFact) { TVPressScope.emit?(fact) }

    private func traceRecord(_ record: TVClaimRecord, _ event: String) { trace?(record, event) }

    /// Lab counters, per press: owned presses with one terminal, no removal and no React Native Menu event
    /// (a fallback removal counts as their report); presses not owned with exactly one removal; presses whose
    /// UIPress more than one recognizer was asked about.
    private func report() {
        guard let counters else { return }
        let owned = recent.filter(\.owned)
        let done = owned.filter { $0.terminal != nil }
        let clean = done.filter { $0.terminals == 1 && $0.removals == 0 && $0.publishes == 0 && $0.fallbacks <= 1 }
        let open = recent.filter { !$0.owned && $0.askers.contains("screen") }
        let single = open.filter { $0.removals + $0.publishes + $0.fallbacks == 1 }
        let shared = recent.filter { $0.askers.count > 1 }
        counters("Menu owned \(done.count) clean \(clean.count) | not owned \(open.count) one removal \(single.count)"
            + " | shared \(shared.count)/\(recent.count) | resets \(resetsListingMenu) | armed \(arms.filter(\.live).count)")
    }

    /// The screen view around a view: the nearest ancestor that implements the patch's methods.
    private static func screen(around view: UIView) -> UIView? {
        var ancestor: UIView? = view
        while let current = ancestor {
            if current.responds(to: #selector(VelaClaimScreen.velaClaimsMenu)) { return current }
            ancestor = current.superview
        }
        return nil
    }

    private static func screen(around press: UIPress) -> UIView? {
        let start = press.responder as? UIView ?? (press.responder as? UIViewController)?.viewIfLoaded
        return start.flatMap { screen(around: $0) }
    }

    private static func now() -> Double { (ProcessInfo.processInfo.systemUptime * 1_000_000).rounded() / 1_000 }
}
#endif
