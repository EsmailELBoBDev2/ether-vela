import AVFoundation
import AVKit
import os
import UIKit

enum TVHDROutput {
    private static let logger = Logger(subsystem: "app.ether.vela", category: "HDRCapabilities")

    @MainActor
    static func modes() -> AVPlayer.HDRMode {
        let eligible = AVPlayer.eligibleForHDRPlayback
        let modes = AVPlayer.availableHDRModes
        let window = UIApplication.shared.connectedScenes.lazy
            .compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        let screen = window?.windowScene?.screen
        let matching = window?.avDisplayManager.isDisplayCriteriaMatchingEnabled
        let potential = screen?.potentialEDRHeadroom
        let current = screen?.currentEDRHeadroom
        let output = TVHDRCapability.permitsHDR(
            eligible: eligible, matching: matching, current: current, potential: potential
        ) ? modes : []
        logger.info("""
            eligibleForHDRPlayback=\(eligible) availableHDRModes=\(modes.rawValue) \
            potentialEDRHeadroom=\(potential.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            currentEDRHeadroom=\(current.map { String(describing: $0) } ?? "unknown", privacy: .public) \
            matchingEnabled=\(matching.map { String($0) } ?? "unknown", privacy: .public) \
            outputHDRModes=\(output.rawValue)
            """)
        return output
    }
}
