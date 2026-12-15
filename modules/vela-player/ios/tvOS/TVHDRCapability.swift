import Foundation

/// What Vela declares for an Apple TV's output. tvOS gives apps no readout of the current HDMI mode, so an
/// HDR-eligible display is `hdrUnproven` unless current EDR headroom exceeds 1.
/// Both HDR states declare the display's HDR modes.
enum TVHDROutputState: String {
    case sdr, sdrRefused, hdrProven, hdrUnproven

    var declaresHDR: Bool { self == .hdrProven || self == .hdrUnproven }

    func declaredModes<Modes: SetAlgebra>(_ available: Modes) -> Modes {
        declaresHDR ? available : []
    }
}

struct TVHDROutputIdentity: Equatable {
    let screen: ObjectIdentifier
    let size: CGSize?
    let matching: Bool
    let modes: Int

    static func == (lhs: Self, rhs: Self) -> Bool {
        lhs.screen == rhs.screen && lhs.matching == rhs.matching && lhs.modes == rhs.modes &&
            lhs.size?.width == rhs.size?.width && lhs.size?.height == rhs.size?.height
    }
}

struct TVHDRRefusalMemory {
    private var refusedOutput: TVHDROutputIdentity?

    mutating func remember(code: Int, state: TVHDROutputState, output: TVHDROutputIdentity) {
        if code == -11868 && state == .hdrUnproven { refusedOutput = output }
    }

    mutating func state(_ probed: TVHDROutputState, output: TVHDROutputIdentity?) -> TVHDROutputState {
        guard let output else { return probed }
        // A proven HDR signal or changed output supersedes the refusal.
        if refusedOutput != output || probed == .hdrProven { reset() }
        return refusedOutput == nil ? probed : .sdrRefused
    }

    mutating func reset() { refusedOutput = nil }
}

enum TVHDRCapability {
    /// An eligible display with an HDR mode can attempt HDR once its window is available.
    /// Current EDR above 1 is positive evidence. Potential headroom and the combined
    /// frame-rate/range matching setting do not describe the active output.
    static func outputState(eligible: Bool, hasWindow: Bool, hasHDRModes: Bool, current: CGFloat?) -> TVHDROutputState {
        guard eligible, hasWindow, hasHDRModes else { return .sdr }
        return (current ?? 1) > 1 ? .hdrProven : .hdrUnproven
    }

    /// The code of an AVPlayer item failure that says the display cannot present the stream's master
    /// (`-11868`, `-11848`), as AetherEngine classifies its own masters: the item's top-level code, and never
    /// when CoreMedia's `-12642` (a malformed playlist) appears in the error chain or the item's error log.
    static func displayRejectionCode(_ error: NSError?, errorLogCodes: [Int] = []) -> Int? {
        guard let error, error.domain == "AVFoundationErrorDomain", !errorLogCodes.contains(-12642) else { return nil }
        var current: NSError? = error
        for _ in 0..<8 {
            guard let value = current else { break }
            if value.domain == "CoreMediaErrorDomain", value.code == -12642 { return nil }
            current = value.userInfo[NSUnderlyingErrorKey] as? NSError
        }
        return error.code == -11868 || error.code == -11848 ? error.code : nil
    }

    private static let hdrRanges: Set<String> = ["hdr10", "hdr10+", "hlg", "dv"]

    /// Whether the server intends to deliver a converted path in HDR, from what its plan states. Any
    /// explicit SDR (the target or a rung AVPlayer could pick) means no. Then the path's target range; else
    /// the range of the rendition it opens with; else, with neither stated, HDR only when every rung of
    /// its ladder is HDR. Anything else is unknown, which is not HDR. This is the server's intent: AVPlayer
    /// picks its own variant, so it is not proof of what was decoded.
    static func intendsHDRDelivery(transport: String, original: Bool, target: String?, openingRendition: String?,
                                   rungs: [(id: String?, range: String?)]) -> Bool {
        guard transport == "hls", !original else { return false }
        let targetRange = target?.lowercased()
        let ranges = rungs.map { $0.range?.lowercased() }
        if targetRange == "sdr" || ranges.contains("sdr") { return false }
        if let targetRange { return hdrRanges.contains(targetRange) }
        if let openingRendition, let opening = rungs.first(where: { $0.id != nil && $0.id == openingRendition }),
           let range = opening.range?.lowercased() {
            return hdrRanges.contains(range)
        }
        return !ranges.isEmpty && ranges.allSatisfy { $0.map(hdrRanges.contains) ?? false }
    }

    /// Whether a display rejection of a server HLS start should restart it once in SDR: the start declared
    /// HDR (proven or not), the server intended HDR on that path, nothing was shown, and, as the engine
    /// requires before it trusts a refusal of its own masters, the display is still HDR-eligible and not
    /// switching modes.
    static func refusalRestartsInSDR(declaredHDR: Bool, intendedHDR: Bool, presented: Bool,
                                     eligibleNow: Bool, switching: Bool) -> Bool {
        declaredHDR && intendedHDR && !presented && eligibleNow && !switching
    }
}
