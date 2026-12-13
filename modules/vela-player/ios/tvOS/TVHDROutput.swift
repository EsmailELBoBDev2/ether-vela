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
        let output = state.declaresHDR ? modes : []
        logger.info("""
            eligibleForHDRPlayback=\(eligible) availableHDRModes=\(modes.rawValue) \
            potentialEDRHeadroom=\(potential.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            currentEDRHeadroom=\(current.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            matchingEnabled=\(matching.map { String($0) } ?? "unknown", privacy: .public) \
            outputHDRModes=\(output.rawValue)
            """)
        return output
    }

    /// Whether the display is switching modes now, as the engine checks before it trusts a refusal.
    static var switchingModes: Bool {
        keyWindow?.avDisplayManager.isDisplayModeSwitchInProgress == true
    }

    private static var keyWindow: UIWindow? {
        UIApplication.shared.connectedScenes.lazy.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
    }
}
