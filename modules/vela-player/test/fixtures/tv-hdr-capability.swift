import Foundation

@main
struct TVHDRCapabilityProbe {
    static func main() {
        // HDR10 and Dolby Vision on a device with HEVC also declare HDR10+.
        let available: Set<String> = ["hdr10", "hdr10+", "dv"]
        let rows: [(name: String, eligible: Bool, matching: Bool?, potential: CGFloat?,
                    probes: [(current: CGFloat?, state: TVHDROutputState)], declaration: Set<String>)] = [
            ("Ineligible", false, true, 2, [(2, .sdr)], []),
            ("Cold probe", true, nil, nil, [(nil, .sdr)], []),
            ("No key window", true, nil, 2, [(2, .sdr)], []),
            ("Current EDR", true, false, 1, [(2, .hdrProven)], available),
            ("Potential EDR", true, false, 2, [(1, .hdrProven)], available),
            ("Fixed output", true, false, 1, [(1, .hdrUnproven)], available),
            ("Fixed Dolby Vision re-probe", true, false, 1, [(1.2, .hdrProven), (1, .hdrUnproven)], available),
            ("Unread headroom", true, false, nil, [(nil, .hdrUnproven)], available),
            ("Matching at unity", true, true, 1, [(1, .hdrProven)], available),
            ("Matching with headroom", true, true, 1, [(2, .hdrProven)], available),
        ]
        for row in rows {
            for probe in row.probes {
                let state = TVHDRCapability.outputState(eligible: row.eligible, matching: row.matching,
                                                        current: probe.current, potential: row.potential)
                precondition(state == probe.state, row.name)
                precondition(state.declaredModes(available) == row.declaration, row.name)
            }
        }

        // Display rejection codes, as the engine classifies its masters.
        let reject = TVHDRCapability.displayRejectionCode
        let av = "AVFoundationErrorDomain"
        let malformed = NSError(domain: "CoreMediaErrorDomain", code: -12642)
        precondition(reject(NSError(domain: av, code: -11868), []) == -11868, "-11868 is a display rejection")
        precondition(reject(NSError(domain: av, code: -11848), []) == -11848, "-11848 is a display rejection")
        precondition(reject(NSError(domain: av, code: -11800), []) == nil, "Other failures are not")
        precondition(reject(NSError(domain: NSURLErrorDomain, code: -1002), []) == nil, "A filtered master is about the playlist")
        precondition(reject(nil, []) == nil, "No error, no rejection")
        precondition(reject(NSError(domain: av, code: -11800, userInfo: [NSUnderlyingErrorKey: NSError(domain: av, code: -11868)]), []) == nil,
                     "Only the item's own code counts, as in the engine")
        precondition(reject(NSError(domain: av, code: -11848, userInfo: [NSUnderlyingErrorKey: malformed]), []) == nil,
                     "A malformed playlist wrapped in -11848 is not about the display")
        precondition(reject(NSError(domain: av, code: -11848), [-12642]) == nil, "Nor when the error log names -12642")
        precondition(reject(NSError(domain: av, code: -11868), [-12938]) == -11868, "Other error log codes do not matter")

        // What the server intends to deliver on a converted path.
        let intends = TVHDRCapability.intendsHDRDelivery
        let hdr: (id: String?, range: String?) = ("base", "hdr10"), dv: (id: String?, range: String?) = ("top", "DV")
        let sdr: (id: String?, range: String?) = ("sdr", "sdr")
        precondition(intends("hls", false, "hdr10", nil, []), "The target range")
        precondition(intends("hls", false, "HLG", nil, []), "Ranges in any case")
        precondition(!intends("hls", false, "sdr", nil, []), "An SDR target")
        precondition(!intends("hls", false, "hdr10", nil, [hdr, sdr]), "Explicit SDR anywhere wins: AVPlayer could pick that rung")
        precondition(intends("hls", false, nil, "base", [hdr, (id: "x", range: nil)]), "The opening rendition beside an unknown range")
        precondition(!intends("hls", false, nil, "base", [hdr, sdr]), "Not beside an SDR rung")
        precondition(intends("hls", false, nil, nil, [hdr, dv]), "Neither stated: every rung HDR")
        precondition(!intends("hls", false, nil, nil, [hdr, (id: "x", range: nil)]), "Neither stated: a rung without a range is unknown")
        precondition(intends("hls", false, nil, "gone", [hdr]), "An opening rendition not in the ladder falls back to the ladder")
        precondition(!intends("hls", false, nil, nil, []), "Nothing stated is unknown")
        precondition(!intends("hls", true, "hdr10", nil, []), "An original over HLS is the engine's")
        precondition(!intends("file", false, "hdr10", nil, []), "Only server HLS")

        // When a display refusal restarts the start in SDR.
        let restarts = TVHDRCapability.refusalRestartsInSDR
        precondition(restarts(true, true, false, true, false), "Declared HDR, intended HDR, before a frame, eligible, settled")
        precondition(!restarts(false, true, false, true, false), "An SDR declaration has nothing to drop")
        precondition(!restarts(true, false, false, true, false), "Not when the server did not intend HDR")
        precondition(!restarts(true, true, true, true, false), "Start-up only")
        precondition(!restarts(true, true, false, false, false), "Not when the display is no longer HDR-eligible")
        precondition(!restarts(true, true, false, true, true), "Not during a display mode switch")
    }
}
