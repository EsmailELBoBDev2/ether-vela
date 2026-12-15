import AVFoundation
import AVKit
import os
import UIKit

@MainActor
enum TVHDROutput {
    private static let logger = Logger(subsystem: "app.ether.vela", category: "HDRCapabilities")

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
        let state = TVHDRCapability.outputState(eligible: eligible, matching: matching, current: current, potential: potential)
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

    /// Read the display again at recovery time without changing the last declaration.
    static var recoveryState: TVHDROutputState? {
        guard let window = keyWindow, !window.avDisplayManager.isDisplayModeSwitchInProgress else { return nil }
        let screen = window.windowScene?.screen
        return TVHDRCapability.outputState(eligible: AVPlayer.eligibleForHDRPlayback,
            matching: window.avDisplayManager.isDisplayCriteriaMatchingEnabled,
            current: screen?.currentEDRHeadroom, potential: screen?.potentialEDRHeadroom)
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

    /// A display refusal sent to the controller for recovery.
    static func logRefusal(code: Int) {
        logger.info("hdrRefusal code=\(code)")
    }

    /// The variant AVPlayer is playing from a server HLS master, whenever its size or video format changes.
    static func logRemoteVariant(format: String, height: Int) {
        logger.info("remoteVariant videoFormat=\(format, privacy: .public) height=\(height) state=\(lastState.rawValue, privacy: .public)")
    }

    private static var keyWindow: UIWindow? {
        UIApplication.shared.connectedScenes.lazy.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    }
}
