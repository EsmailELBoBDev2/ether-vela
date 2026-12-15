// Apple TV: which Menu presses the watch screen's player owns. A press is owned or not once, when it begins,
// and stays so to its end: an owned press reaches JavaScript only as identified facts (began, then exactly one
// of ended, cancelled or interrupted), never as the screen's removal or React Native's Menu event; a press
// that is not owned keeps today's path untouched.
//
// JavaScript arms a generation for a player's press scope (`arm`); native confirms it on the press fact stream
// (`armed`, or `unarmed` when the scope has no protected screen around it) and binds it to the screen that
// encloses that scope. Arming waits until the scope is in a window and the fact stream has its emitter, so
// JavaScript always hears the generation native owns presses for. A press is owned when it begins on that
// screen while the generation is armed, the fact stream has a listener, the scope is in a window and the app
// is active. Whichever recognizer is asked about the press first decides (the screen's Menu recognizer, React
// Native's, the scope's or the claim's own observer); the others read the same answer. UIKit reuses one
// UIPress object for later presses of the same key, so a press is the object together with the timestamp it
// began with.
//
// Native only reports; the player's shared JavaScript decides what a press does. Each owned press gets
// exactly one terminal fact, never retried, with the owner's state then (`listening`, `released` after a
// disarm, `superseded` when a newer generation is armed on its screen) and whether its screen still took
// Menu (`takesMenu`; when not, UIKit handled the press). A `disarmed` answer waits until the generation has no
// owned press left open, and JavaScript keeps listening until that answer, so every terminal is heard while
// the stream exists. Ownership ends with the player (disarm), the app leaving the foreground (open presses
// end `interrupted`) or the stream (open presses end `interrupted` then, with nothing reported). A press not
// owned is left to the screen and React Native, as without the claim.
//
// The dependency patches reach this class by its Objective-C name (VelaPressClaim); without it every press is
// not owned. Nothing here is armed until JavaScript asks.
#if os(tvOS)
import UIKit

/// What the react-native-screens patch adds to its screen view (RNSScreen.mm), called by selector.
@objc protocol VelaClaimScreen {
    /// The screen takes Menu itself (a modal whose removal JavaScript prevents): only then is a press owned.
    func velaClaimsMenu() -> Bool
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

    /// Whether this Left or Right press is claimed (it began while the hand-off window was open).
    @objc(velaClaimsArrow:)
    static func claimsArrow(_ press: UIPress) -> Bool {
        MainActor.assumeIsolated { TVArrowClaim.shared.decide(press) }
    }

    /// React Native would publish this event for a Left or Right press: true when it is claimed, and the event
    /// went to the player as an identified fact instead.
    @objc(velaRedirectArrow:type:keyAction:)
    static func redirectArrow(_ press: UIPress, type: String, keyAction: NSNumber?) -> Bool {
        MainActor.assumeIsolated { TVArrowClaim.shared.redirect(press, type: type, keyAction: keyAction?.intValue ?? -1) }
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
    /// The removals this press caused (the screen's own recognizer; none for an owned press).
    var removals = 0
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
        /// The `disarmed` answer, held until the generation has no owned press left open.
        var answer: TVPressFact?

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
    /// `disarmed` answers given while the stream had no emitter, sent when it gets one (JavaScript keeps its
    /// listener until the answer).
    private var unsent: [TVPressFact] = []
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
        let answers = unsent
        unsent.removeAll()
        for answer in answers { emit(answer) }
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
    /// 0 when it was never armed) once every press it owns has had its terminal fact: JavaScript keeps its
    /// listener until this answer, so it hears them.
    func disarm(_ token: String, request: Int) {
        waiting.removeAll { $0.request == request }
        let arm = arms.first { $0.live && $0.scope == token && $0.request == request }
        let answer = TVPressFact(id: request, type: "claim", phase: "disarmed", origin: "none", at: Self.now(), scope: token, claim: arm?.generation ?? 0)
        if let arm {
            arm.live = false
            arm.answer = answer
            TVArrowClaim.shared.disarmed(arm.generation)
            // Its presses: one asked about that never began will never end (dropped now, nothing was sent);
            // one still down gets a bounded wait, then is reported interrupted, so the answer always comes.
            let generation = arm.generation
            for record in records.values where record.owned && record.generation == generation && record.terminal == nil && !record.beganSent {
                record.terminal = "dropped"
                record.screen = nil
                traceRecord(record, "dropped")
            }
            DispatchQueue.main.asyncAfter(deadline: .now() + Self.disarmWait) {
                MainActor.assumeIsolated { TVClaimLedger.shared.endWait(generation) }
            }
        } else {
            send(answer)
        }
        retireIdle()
        report()
    }

    /// An answer now, or when the stream gets its emitter.
    private func send(_ answer: TVPressFact) {
        if TVPressScope.emit != nil { emit(answer) } else { unsent.append(answer) }
    }

    /// The fact stream lost its last listener, or the module went: every generation retires. Facts already
    /// sent are not revisited.
    func emitterGone() {
        waiting.removeAll()
        // Nobody is left to answer: a held answer must not reach the next JavaScript (its request numbers
        // start again).
        for arm in arms { arm.live = false; arm.answer = nil }
        // Nobody can hear an owned press any more: each one still open ends now (interrupted, traced
        // `listener-stopped`, nothing sent), so no record keeps its observer waiting for an end UIKit may
        // never send.
        interruptAll { _ in true }
        TVArrowClaim.shared.revoke("emitter-gone")
        retireIdle()
        unsent.removeAll()
        report()
    }

    /// A press scope left its window: owned presses whose screen has gone are interrupted.
    func scopeLeft() {
        interruptAll { $0.screen?.window == nil }
        TVArrowClaim.shared.ledgerChanged("scope-left") { [self] generation in isLive(generation) }
    }

    /// Whether this generation still listens with its scope in a window.
    func isLive(_ generation: Int) -> Bool {
        guard let arm = arm(generation) else { return false }
        return arm.live && arm.scopeView?.window != nil
    }

    /// Whether this generation listens and the press is on its screen (its responder is inside it).
    func listens(_ generation: Int, press: UIPress) -> Bool {
        guard isLive(generation), let arm = arm(generation), let screen = arm.screen else { return false }
        return Self.screen(around: press) === screen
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

    /// An owned Menu press ended or was cancelled, as the claim's observer or the player's scope saw it
    /// (either may see it first; the second changes nothing). A press's timestamp is its latest phase's, so
    /// the record is found by the object, which a new press replaces at its began.
    func finished(_ press: UIPress, phase: String) {
        guard let record = records[ObjectIdentifier(press)], record.owned, record.terminal == nil else { return }
        terminate(record, phase)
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

    /// An owned press's one terminal report, never retried: its phase, the owner's state (`listening`: its
    /// generation still armed; `released`: disarmed since; `superseded`: a newer generation armed on its
    /// screen) and whether its screen still takes Menu (false: UIKit handles the press itself). JavaScript
    /// decides what it does. With no emitter (the module went) nothing can be reported.
    private func terminate(_ record: TVClaimRecord, _ phase: String) {
        record.terminal = phase
        record.terminals += 1
        let superseded = arms.contains { $0.live && $0.generation > record.generation && $0.screen === record.screen }
        let reason = superseded ? "superseded" : arm(record.generation)?.live == true ? "listening" : "released"
        let screen = record.screen
        let takesMenu = screen?.window != nil && (screen as AnyObject?)?.velaClaimsMenu?() == true
        record.screen = nil
        if TVPressScope.emit != nil {
            record.sent = true
            emit(fact(record, phase, reason: reason, takesMenu: takesMenu))
            if phase == "ended", reason == "listening", takesMenu {
                TVArrowClaim.shared.open(scope: record.scope, generation: record.generation, id: record.id)
            }
            traceRecord(record, "\(phase) \(reason)\(takesMenu ? "" : " untaken")")
        } else {
            traceRecord(record, "listener-stopped")
        }
        retireIdle()
        report()
    }

    /// How long a disarm waits for its generation's presses still down (a lost end) before reporting them.
    static let disarmWait: TimeInterval = 60

    private func endWait(_ generation: Int) {
        interruptAll { $0.generation == generation && self.arm(generation)?.live != true }
        retireIdle()
        report()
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
            if let answer = arm.answer { arm.answer = nil; send(answer) }
        }
        arms.removeAll { !$0.live && !open.contains($0.generation) }
    }

    /// Keeps the records bounded: a record is kept 30 s (the screen's tap comes after the press's end), then
    /// dropped; an owned press still down after that long is interrupted first.
    private func prune() {
        let now = ProcessInfo.processInfo.systemUptime
        interruptAll { now - $0.began >= 30 }
        records = records.filter { now - $0.value.began < 30 }
        screenLast = screenLast.filter { $0.value.screen != nil && now - $0.value.began < 30 }
    }

    private func fact(_ record: TVClaimRecord, _ phase: String, reason: String = "", takesMenu: Bool = true) -> TVPressFact {
        TVPressFact(id: record.id, type: "claim", phase: phase, origin: "none",
                    at: (record.press.timestamp * 1_000_000).rounded() / 1_000, scope: record.scope, claim: record.generation,
                    reason: reason, takesMenu: takesMenu)
    }

    private func emit(_ fact: TVPressFact) { TVPressScope.emit?(fact) }

    private func traceRecord(_ record: TVClaimRecord, _ event: String) { trace?(record, event) }

    /// Lab counters, per press: owned presses with one terminal, no removal and no React Native Menu event;
    /// presses not owned with exactly one removal; presses whose UIPress more than one recognizer was asked
    /// about.
    private func report() {
        guard let counters else { return }
        let owned = recent.filter(\.owned)
        let done = owned.filter { $0.terminal != nil }
        let clean = done.filter { $0.terminals == 1 && $0.removals == 0 && $0.publishes == 0 }
        let open = recent.filter { !$0.owned && $0.askers.contains("screen") }
        let single = open.filter { $0.removals + $0.publishes == 1 }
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

    static func now() -> Double { (ProcessInfo.processInfo.systemUptime * 1_000_000).rounded() / 1_000 }
}

/// Left and Right in the Back hand-off. A Back that hides the controls hands focus to the picture; an arrow
/// that begins on a control before the picture has focus is the first step (the player's rule, back-steps.ts).
/// Native only identifies such arrows; the shared code decides what each one does.
///
/// The window opens at an owned Menu press's `ended` fact (its generation listening, its screen taking Menu)
/// when the player of that scope said a Back there hands off (`eligible`), and belongs to that press: its
/// scope, generation and id. Its exits: focus lands on the picture; the shared code resolves that hand-off
/// (`resolved`, naming the press; a late call for an older press does nothing); its generation is disarmed;
/// the stream loses its emitter; the scope leaves its window; the app resigns active. A safety close after
/// 60 s logs itself; it is not the normal path. Resigning active and losing the emitter also revoke the arrows
/// claimed so far (`revoke`).
///
/// An arrow is claimed when it begins while the window is open, on the window's screen, with its generation
/// listening: its scope facts say so (`claimed`), and React Native's events for it come to the player as
/// identified `key` facts instead of being published, while the stream has its emitter, the generation still
/// listens and the app is active (otherwise React Native publishes them as usual). Presses are known by object
/// and the timestamp they began with (UIKit reuses the object). Up, Down, swipes and every other press are
/// untouched.
@MainActor
final class TVArrowClaim {
    static let shared = TVArrowClaim()
    private struct Window { let scope: String; let generation: Int; let id: Int }
    private final class Claim {
        let press: UIPress
        let began: TimeInterval
        let owned: Bool
        let generation: Int
        /// The scope's id for the press, from its began fact (its key facts carry it).
        var id: Int?
        var scope = ""
        init(press: UIPress, began: TimeInterval, owned: Bool, generation: Int) {
            self.press = press
            self.began = began
            self.owned = owned
            self.generation = generation
        }
    }
    private var pictures: [String: String] = [:]
    /// The picture each scope named last (the window closes when focus lands there).
    private var lastPicture: [String: String] = [:]
    private var window: Window?
    private var safety: DispatchWorkItem?
    private var claims: [ObjectIdentifier: Claim] = [:]
    private var observers: [NSObjectProtocol] = []
    var trace: (([String: Any]) -> Void)?

    private init() {
        let center = NotificationCenter.default
        observers.append(center.addObserver(forName: UIFocusSystem.didUpdateNotification, object: nil, queue: .main) { note in
            let context = note.userInfo?[UIFocusSystem.focusUpdateContextUserInfoKey] as? UIFocusUpdateContext
            let id = (context?.nextFocusedItem as? UIView)?.accessibilityIdentifier
            MainActor.assumeIsolated { TVArrowClaim.shared.focused(id) }
        })
        observers.append(center.addObserver(forName: UIApplication.willResignActiveNotification, object: nil, queue: .main) { _ in
            MainActor.assumeIsolated { TVArrowClaim.shared.revoke("resign") }
        })
    }

    /// The player of `scope` says whether a Back now hands focus to the picture with this identifier (nil: no).
    /// It gates the next window only: the hand-off itself turns it off.
    func eligible(_ scope: String, picture: String?) {
        if let picture { pictures[scope] = picture; lastPicture[scope] = picture } else { pictures[scope] = nil }
    }

    /// An owned Menu press ended while its generation listens and its screen takes Menu.
    func open(scope: String, generation: Int, id: Int) {
        guard pictures[scope] != nil else { return }
        window = Window(scope: scope, generation: generation, id: id)
        safety?.cancel()
        let item = DispatchWorkItem { MainActor.assumeIsolated { TVArrowClaim.shared.close("safety") } }
        safety = item
        DispatchQueue.main.asyncAfter(deadline: .now() + 60, execute: item)
        trace?(["ev": "arrow-window", "state": "open", "scope": scope, "claim": generation, "id": id])
    }

    /// The shared code ended the hand-off this owned Menu press opened.
    func resolved(scope: String, generation: Int, id: Int) {
        guard let window, window.scope == scope, window.generation == generation, window.id == id else { return }
        close("resolved")
    }

    /// The ledger disarmed this generation.
    func disarmed(_ generation: Int) {
        if window?.generation == generation { close("disarmed") }
    }

    /// The stream lost its emitter, or a scope left its window (`stillThere` says whether the window's own
    /// generation still listens in a window).
    func ledgerChanged(_ why: String, stillThere: (Int) -> Bool) {
        if let window, !stillThere(window.generation) { close(why) }
    }

    private func focused(_ id: String?) {
        guard let window, let id, id == lastPicture[window.scope] else { return }
        close("picture-focused")
    }

    /// The app resigns active or the stream loses its emitter: the window closes and every arrow claimed so
    /// far is revoked, so a key event of one that comes later (in the background or after the return) is
    /// React Native's again. A window that closes normally keeps its claims: an arrow begun in it still
    /// finishes as identified.
    func revoke(_ why: String) {
        close(why)
        guard !claims.isEmpty else { return }
        let revoked = claims.values.filter(\.owned).count
        claims.removeAll()
        trace?(["ev": "arrow-revoked", "why": why, "count": revoked])
    }

    func close(_ why: String) {
        guard let window else { return }
        self.window = nil
        safety?.cancel()
        safety = nil
        trace?(["ev": "arrow-window", "state": "closed", "why": why, "claim": window.generation, "id": window.id])
    }

    /// Decided by the first one asked at the press's began (React Native's recognizer or the scope); the
    /// same answer after, for that press.
    @discardableResult
    func decide(_ press: UIPress) -> Bool {
        guard press.type == .leftArrow || press.type == .rightArrow else { return false }
        let key = ObjectIdentifier(press)
        if let known = claims[key], known.press === press, press.phase != .began || known.began == press.timestamp {
            return known.owned
        }
        guard press.phase == .began else { return false }
        var owned = false
        if let window, TVPressScope.emit != nil, UIApplication.shared.applicationState == .active,
           TVClaimLedger.shared.listens(window.generation, press: press) {
            owned = true
        }
        let now = ProcessInfo.processInfo.systemUptime
        claims = claims.filter { now - $0.value.began < 30 }
        claims[key] = Claim(press: press, began: press.timestamp, owned: owned, generation: window?.generation ?? 0)
        trace?(["ev": "arrow-claim", "owned": owned, "press": press.type == .leftArrow ? "left" : "right"])
        return owned
    }

    /// The scope reported this press's began: its id and token.
    func note(_ press: UIPress, id: Int, scope: String) {
        guard let claim = claims[ObjectIdentifier(press)], claim.press === press, claim.began == press.timestamp else { return }
        claim.id = id
        claim.scope = scope
    }

    /// React Native would publish this event for a Left or Right press: true when it went to the player as an
    /// identified fact instead (the press was claimed and not revoked, the scope reported it, its generation
    /// still listens, the app is active).
    func redirect(_ press: UIPress, type: String, keyAction: Int) -> Bool {
        guard let claim = claims[ObjectIdentifier(press)], claim.press === press, claim.owned, let id = claim.id,
              TVPressScope.emit != nil, UIApplication.shared.applicationState == .active,
              TVClaimLedger.shared.isLive(claim.generation) else { return false }
        var fact = TVPressFact(id: id, type: type, phase: "key", origin: Self.focusedIdentifier(), at: TVClaimLedger.now(), scope: claim.scope)
        fact.keyAction = keyAction
        TVPressScope.emit?(fact)
        trace?(["ev": "arrow-redirect", "pressId": id, "type": type, "keyAction": keyAction])
        return true
    }

    /// Where focus is now, as React Native names the control of a key event.
    private static func focusedIdentifier() -> String {
        let window = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }.flatMap(\.windows).first(where: \.isKeyWindow)
        let item = window.flatMap { UIFocusSystem.focusSystem(for: $0)?.focusedItem }
        return TVPressRecognizer.identifier(item as? UIView)
    }
}
#endif
