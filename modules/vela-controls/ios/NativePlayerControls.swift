import ExpoModulesCore
import UIKit
import VelaPlayer

private struct ControlsEnvelope: Decodable {
    let generation: Int
    let body: String
}

private struct ControlsModel: Decodable {
    let session: String
    let source: Int
    let label: String
    let back: Double
    let forward: Double
    let marks: [Double]
    let font: String?
    let fontSize: CGFloat
    let trackHeight: CGFloat
    let labelHeight: CGFloat
    let thumbRadius: CGFloat
    let strong: UInt32
    let track: UInt32
    let ink: UInt32
    let secondary: UInt32
    let accent: UInt32
    let page: UInt32

    // React Native processColor supplies ARGB on native hosts.
    static func color(_ value: UInt32) -> UIColor {
        UIColor(red: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255,
                blue: CGFloat(value & 255) / 255, alpha: CGFloat(value >> 24) / 255)
    }
}

final class NativePlayerControls: ExpoView {
    let onTimelineFocus = EventDispatcher()
    private static let decoder = DispatchQueue(label: "app.ether.vela.controls.decode", qos: .userInitiated)
    private var request = 0
    private var generation = -1
    private var model: ControlsModel?
    private var clock: PlaybackControls.Clock?
    private let track = CALayer()
    private let buffered = CALayer()
    private let played = CALayer()
    private let markers = CALayer()
    private let thumb = CALayer()
    private let elapsed = UILabel()
    private let duration = UILabel()
    private var lastElapsed = -1
    private var lastDuration = -1
    private var active = false
    private var preferred = false
    private var target: Double?
    private var grabbed = false
    private var timer: Timer?
    private var settle: DispatchWorkItem?
    private var pendingKey: Double?
    private var displayLink: CADisplayLink?
    private var frameCount = 0
    private var worstFrame = 0.0
    private var frameStart = 0.0
    private var lastFrame = 0.0
    var diagnostics = false { didSet { updateDisplayLink() } }

    required init(appContext: AppContext? = nil) {
        super.init(appContext: appContext)
        backgroundColor = .clear
        for item in [track, buffered, played, markers, thumb] { layer.addSublayer(item) }
        for label in [elapsed, duration] {
            addSubview(label)
            label.isUserInteractionEnabled = false
        }
        accessibilityIdentifier = "player-scrubber"
        isAccessibilityElement = true
        accessibilityTraits = .adjustable
    }

    func submit(_ payload: String) {
        request += 1
        let submitted = request
        Self.decoder.async { [weak self] in
            let decoder = JSONDecoder()
            guard let envelope = try? decoder.decode(ControlsEnvelope.self, from: Data(payload.utf8)),
                  let next = try? decoder.decode(ControlsModel.self, from: Data(envelope.body.utf8)) else { return }
            DispatchQueue.main.async { [weak self] in
                guard let self, self.request == submitted, envelope.generation > self.generation else { return }
                self.generation = envelope.generation
                self.apply(next)
            }
        }
    }

    private func apply(_ next: ControlsModel) {
        if model?.session != next.session || model?.source != next.source { cancel() }
        model = next
        accessibilityLabel = next.label
        track.backgroundColor = ControlsModel.color(next.track).cgColor
        buffered.backgroundColor = ControlsModel.color(next.strong).cgColor
        thumb.backgroundColor = ControlsModel.color(next.ink).cgColor
        let font = next.font.flatMap { UIFont(name: $0, size: next.fontSize) }
            ?? UIFont.monospacedDigitSystemFont(ofSize: next.fontSize, weight: .regular)
        for label in [elapsed, duration] {
            label.font = UIFontMetrics.default.scaledFont(for: font)
            label.textColor = ControlsModel.color(next.secondary)
        }
        markers.sublayers?.forEach { $0.removeFromSuperlayer() }
        for _ in next.marks {
            let mark = CALayer()
            mark.backgroundColor = ControlsModel.color(next.page).cgColor
            markers.addSublayer(mark)
        }
        refresh()
        claimFocus()
    }

    func setControlsEnabled(_ value: Bool) {
        guard active != value else { return }
        active = value
        isUserInteractionEnabled = value
        accessibilityElementsHidden = !value
        if !active { cancel() }
        schedule()
        claimFocus()
    }

    func preferTimeline(_ value: Bool) {
        guard preferred != value else { return }
        preferred = value
        claimFocus()
    }

    override func didMoveToWindow() {
        super.didMoveToWindow()
        if window == nil { cancel() }
        schedule()
        claimFocus()
    }

    private func schedule() {
        timer?.invalidate()
        timer = nil
        if active && window != nil {
            let update = Timer(timeInterval: 0.1, repeats: true) { [weak self] _ in
                MainActor.assumeIsolated { self?.refresh() }
            }
            RunLoop.main.add(update, forMode: .common)
            timer = update
        }
        refresh()
        updateDisplayLink()
    }

    private func refresh() {
        guard let model else { return }
        clock = PlaybackControls.read(session: model.session, source: model.source)
        let position = second(target ?? clock?.position ?? 0)
        let length = second(clock?.duration ?? 0)
        if position != lastElapsed {
            lastElapsed = position
            elapsed.text = time(position)
            accessibilityValue = elapsed.text
        }
        if length != lastDuration {
            lastDuration = length
            duration.text = time(length)
        }
        placeTimeline()
    }

    private func endpoint(_ seconds: Double) -> CGFloat {
        let length = clock?.duration ?? 0
        let fraction = length > 0 ? min(1, max(0, seconds / length)) : 0
        return bounds.width * (effectiveUserInterfaceLayoutDirection == .rightToLeft ? 1 - fraction : fraction)
    }

    override func layoutSubviews() {
        super.layoutSubviews()
        placeTimeline()
    }

    private func placeTimeline() {
        guard let model, let clock else { return }
        let selected = isFocused || target != nil
        let bar: CGFloat = selected ? 6 : 4
        let center = model.trackHeight / 2
        let head = endpoint(target ?? clock.position)
        let start = endpoint(clock.bufferStart)
        let end = endpoint(clock.bufferEnd)
        let origin = endpoint(0)
        CATransaction.begin()
        CATransaction.setDisableActions(true)
        track.frame = CGRect(x: 0, y: center - bar / 2, width: bounds.width, height: bar)
        track.cornerRadius = bar / 2
        buffered.frame = CGRect(x: min(start, end), y: track.frame.minY, width: abs(end - start), height: bar)
        played.frame = CGRect(x: min(origin, head), y: track.frame.minY, width: abs(head - origin), height: bar)
        played.backgroundColor = ControlsModel.color(selected ? model.accent : model.ink).cgColor
        if let layers = markers.sublayers {
            for (index, mark) in layers.enumerated() {
                mark.frame = CGRect(x: endpoint(model.marks[index]), y: track.frame.minY, width: 1, height: bar)
            }
        }
        let radius = model.thumbRadius
        thumb.frame = CGRect(x: head - radius, y: center - radius, width: 2 * radius, height: 2 * radius)
        thumb.cornerRadius = radius
        CATransaction.commit()
        elapsed.frame = CGRect(x: 0, y: model.trackHeight, width: bounds.width / 2, height: model.labelHeight)
        duration.frame = CGRect(x: bounds.width / 2, y: model.trackHeight, width: bounds.width / 2, height: model.labelHeight)
        elapsed.textAlignment = .natural
        duration.textAlignment = effectiveUserInterfaceLayoutDirection == .rightToLeft ? .left : .right
        if effectiveUserInterfaceLayoutDirection == .rightToLeft {
            let frame = elapsed.frame
            elapsed.frame = duration.frame
            duration.frame = frame
            elapsed.textAlignment = .right
        }
    }

    private func step(_ direction: Double, held: Double = 0) {
        guard let model, let clock, clock.duration > 0 else { return }
        let amount = direction > 0 ? model.forward : -model.back
        target = min(clock.duration, max(0, (target ?? clock.position) + amount * min(10, 1 + floor(held / 0.5))))
        if !grabbed {
            settle?.cancel()
            let work = DispatchWorkItem { [weak self] in self?.commit() }
            settle = work
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.65, execute: work)
        }
        refresh()
    }

    private func commit() {
        let seconds = target
        cancel()
        if let model, let seconds, abs(seconds - (clock?.position ?? 0)) > 0.01 {
            PlaybackControls.perform(session: model.session, source: model.source, action: "seek", seconds: seconds)
        }
        refresh()
    }

    private func cancel() {
        settle?.cancel()
        settle = nil
        target = nil
        grabbed = false
    }

    override func accessibilityIncrement() { step(1); commit() }
    override func accessibilityDecrement() { step(-1); commit() }

    #if os(tvOS)
    override var canBecomeFocused: Bool { active && model != nil }

    private func claimFocus() {
        guard active, preferred, model != nil, window != nil else { return }
        UIFocusSystem(for: self)?.requestFocusUpdate(to: self)
        UIFocusSystem(for: self)?.updateFocusIfNeeded()
    }

    override func didUpdateFocus(in context: UIFocusUpdateContext, with coordinator: UIFocusAnimationCoordinator) {
        super.didUpdateFocus(in: context, with: coordinator)
        if context.nextFocusedView === self {
            onTimelineFocus(["focused": true])
        } else if context.previouslyFocusedView === self {
            if grabbed { cancel() } else if target != nil { commit() }
            onTimelineFocus(["focused": false])
        }
        refresh()
    }

    override func shouldUpdateFocus(in context: UIFocusUpdateContext) -> Bool {
        if context.previouslyFocusedView === self &&
            (context.focusHeading.contains(.left) || context.focusHeading.contains(.right)) { return false }
        return super.shouldUpdateFocus(in: context)
    }

    private var hold: Timer?
    private func remoteStep(_ direction: Double, stamp: Double) {
        hold?.invalidate()
        let rtl = effectiveUserInterfaceLayoutDirection == .rightToLeft
        let side = rtl ? -direction : direction
        pendingKey = stamp
        step(side)
        let update = Timer(timeInterval: 0.15, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.step(side, held: ProcessInfo.processInfo.systemUptime - stamp) }
        }
        hold = update
        RunLoop.main.add(update, forMode: .common)
    }

    override func pressesBegan(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        guard let press = presses.first, isFocused, active else { super.pressesBegan(presses, with: event); return }
        switch press.type {
        case .leftArrow: remoteStep(-1, stamp: press.timestamp)
        case .rightArrow: remoteStep(1, stamp: press.timestamp)
        case .select: break
        default: super.pressesBegan(presses, with: event)
        }
    }

    override func pressesEnded(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        switch presses.first?.type {
        case .leftArrow, .rightArrow: hold?.invalidate(); hold = nil
        case .select:
            pendingKey = presses.first?.timestamp
            if target != nil { commit() }
            else { grabbed = true; target = clock?.position; refresh() }
        default: super.pressesEnded(presses, with: event)
        }
    }

    override func pressesCancelled(_ presses: Set<UIPress>, with event: UIPressesEvent?) {
        hold?.invalidate()
        hold = nil
        super.pressesCancelled(presses, with: event)
    }
    #else
    private func claimFocus() {}

    private func drag(_ touches: Set<UITouch>, finish: Bool) {
        guard active, let x = touches.first?.location(in: self).x, bounds.width > 0,
              let clock, clock.duration > 0 else { return }
        let fraction = min(1, max(0, x / bounds.width))
        target = clock.duration * (effectiveUserInterfaceLayoutDirection == .rightToLeft ? 1 - fraction : fraction)
        if finish { commit() } else { refresh() }
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent?) { drag(touches, finish: false) }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent?) { drag(touches, finish: false) }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent?) { drag(touches, finish: true) }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent?) { cancel(); refresh() }
    #endif

    private func updateDisplayLink() {
        displayLink?.invalidate()
        displayLink = nil
        if diagnostics, active, window != nil {
            let link = CADisplayLink(target: self, selector: #selector(diagnosticFrame(_:)))
            link.add(to: .main, forMode: .common)
            displayLink = link
        }
    }

    @objc private func diagnosticFrame(_ link: CADisplayLink) {
        let now = link.timestamp
        if let pendingKey {
            print("Vela native controls key \(Int(pendingKey * 1000)) drawn \(Int(now * 1000))")
            self.pendingKey = nil
        }
        if frameStart == 0 { frameStart = now }
        if lastFrame > 0 { worstFrame = max(worstFrame, now - lastFrame) }
        frameCount += 1
        lastFrame = now
        if now - frameStart >= 1 {
            print("Vela native controls frames \(frameCount) worst \(Int(worstFrame * 1000))ms")
            frameStart = now
            frameCount = 0
            worstFrame = 0
        }
    }

    private func second(_ value: Double) -> Int { value.isFinite ? Int(min(100_000_000, max(0, value))) : 0 }

    private func time(_ total: Int) -> String {
        let minutes = total / 60
        if minutes < 60 { return String(format: "%d:%02d", minutes, total % 60) }
        return String(format: "%d:%02d:%02d", minutes / 60, minutes % 60, total % 60)
    }
}
