import AVFoundation
import AVKit
import os
import UIKit

@MainActor
enum TVHDROutput {
    private static let logger = Logger(subsystem: "app.ether.vela", category: "HDRCapabilities")
    nonisolated static let refusalChanged = Notification.Name("VelaTVHDRRefusalChanged")
    private static var refusals = TVHDRRefusalMemory()

    /// The state behind the last declaration.
    private(set) static var lastState = TVHDROutputState.sdr

    static func modes() -> AVPlayer.HDRMode {
        let eligible = AVPlayer.eligibleForHDRPlayback
        let modes = AVPlayer.availableHDRModes
        let window = keyWindow
        let screen = window?.windowScene?.screen
        let matching = window?.avDisplayManager.isDisplayCriteriaMatchingEnabled
        let potential = screen?.potentialEDRHeadroom
        let current = screen?.currentEDRHeadroom
        let probed = TVHDRCapability.outputState(eligible: eligible, hasWindow: window != nil,
                                                hasHDRModes: !modes.isEmpty, current: current)
        let state = refusals.state(probed, output: identity(window: window, modes: modes))
        lastState = state
        let output = state.declaredModes(modes)
        logger.info("""
            outputState=\(state.rawValue, privacy: .public) \
            eligibleForHDRPlayback=\(eligible) availableHDRModes=\(modes.rawValue) \
            potentialEDRHeadroom=\(potential.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            currentEDRHeadroom=\(current.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            matchingEnabled=\(matching.map { String($0) } ?? "unknown", privacy: .public) \
            outputHDRModes=\(output.rawValue)
            """)
        return output
    }

    static func changed() { refusals.reset() }
    /// Read the display again at recovery time without changing the last declaration.
    static var recoveryState: TVHDROutputState? {
        guard let window = keyWindow, !window.avDisplayManager.isDisplayModeSwitchInProgress else { return nil }
        let screen = window.windowScene?.screen
        let available = AVPlayer.availableHDRModes
        let probed = TVHDRCapability.outputState(eligible: AVPlayer.eligibleForHDRPlayback, hasWindow: true,
                                                 hasHDRModes: !available.isEmpty, current: screen?.currentEDRHeadroom)
        return refusals.state(probed, output: identity(window: window, modes: available))
    }

    /// Whether the display is switching modes now, as the engine checks before it trusts a refusal.
    static var switchingModes: Bool {
        keyWindow?.avDisplayManager.isDisplayModeSwitchInProgress == true
    }

    /// A server HLS start: the output state of the latest probe, the ranges its plan states, and the intended
    /// delivery read from them.
    static func logServerStart(probe: TVHDROutputState, ranges: String, intendsHDR: Bool) {
        logger.info("serverStart lastProbe=\(probe.rawValue, privacy: .public) \(ranges, privacy: .public) intendedHDR=\(intendsHDR)")
    }

    /// A server HDR start the display refused, restarting once in SDR.
    static func logRefusal(code: Int) {
        logger.info("hdrRefusal code=\(code)")
        if let output = identity(window: keyWindow, modes: AVPlayer.availableHDRModes) {
            refusals.remember(code: code, state: lastState, output: output)
            let previous = lastState
            _ = modes()
            if previous != lastState { NotificationCenter.default.post(name: refusalChanged, object: nil) }
        }
    }

    /// The variant AVPlayer is playing from a server HLS master, whenever its size or video format changes.
    static func logRemoteVariant(format: String, height: Int) {
        logger.info("remoteVariant videoFormat=\(format, privacy: .public) height=\(height) state=\(lastState.rawValue, privacy: .public)")
    }

    private static func identity(window: UIWindow?, modes: AVPlayer.HDRMode) -> TVHDROutputIdentity? {
        guard let window, let screen = window.windowScene?.screen else { return nil }
        return TVHDROutputIdentity(screen: ObjectIdentifier(screen), size: screen.currentMode?.size,
                                   matching: window.avDisplayManager.isDisplayCriteriaMatchingEnabled, modes: modes.rawValue)
    }

    private static var keyWindow: UIWindow? {
        UIApplication.shared.connectedScenes.lazy.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    }
}
