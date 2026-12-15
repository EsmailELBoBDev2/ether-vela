import Foundation

@main
struct TVHDRCapabilityProbe {
    static func main() {
        let state = TVHDRCapability.outputState

        // Declaration.
        precondition(state(false, true, true, 2) == .sdr, "An ineligible output cannot use HDR")
        precondition(state(true, false, true, 2) == .sdr, "Without a key window even headroom waits")
        precondition(state(true, true, false, 2) == .sdr, "No advertised HDR modes means SDR")
        precondition(state(true, true, true, 1.2) == .hdrProven, "Current EDR proves HDR")
        precondition(state(true, true, true, 1) == .hdrUnproven, "When headroom drops, keep declaring HDR")
        precondition(state(true, true, true, nil) == .hdrUnproven, "Unread current headroom is unknown")
        let modes: Set<String> = ["hdr10", "hdr10+", "dv"]
        precondition(TVHDROutputState.sdr.declaredModes(modes).isEmpty, "An ineligible output declares no HDR modes")
        precondition(TVHDROutputState.sdrRefused.declaredModes(modes).isEmpty, "An earlier display refusal suppresses HDR modes")
        precondition(TVHDROutputState.hdrUnproven.declaredModes(modes) == modes, "An unproven output can try its advertised HDR modes")
        precondition(TVHDROutputState.hdrProven.declaredModes(modes) == modes, "A proven output keeps its advertised HDR modes")

        let screen = NSObject()
        let output = TVHDROutputIdentity(screen: ObjectIdentifier(screen), size: CGSize(width: 3840, height: 2160),
                                         matching: false, modes: 1)
        let changed = TVHDROutputIdentity(screen: output.screen, size: output.size, matching: true, modes: 1)
        var remembered = TVHDRRefusalMemory()
        remembered.remember(code: -11848, state: .hdrUnproven, output: output)
        precondition(remembered.state(.hdrUnproven, output: output) == .hdrUnproven, "An incompatible asset does not prove an output refusal")
        remembered.remember(code: -11868, state: .hdrUnproven, output: output)
        precondition(remembered.state(.sdr, output: nil) == .sdr, "A probe without a window remains SDR")
        precondition(remembered.state(.hdrUnproven, output: output) == .sdrRefused, "The same output uses SDR for subsequent titles")
        precondition(remembered.state(.hdrUnproven, output: changed) == .hdrUnproven, "A changed output can try HDR again")
        remembered.remember(code: -11868, state: .hdrUnproven, output: output)
        precondition(remembered.state(.hdrProven, output: output) == .hdrProven, "Current HDR evidence supersedes the old refusal")
        remembered.remember(code: -11868, state: .hdrUnproven, output: output)
        remembered.reset()
        precondition(remembered.state(.hdrUnproven, output: output) == .hdrUnproven, "A display mode change clears the refusal even at the same resolution")

        // Display rejection codes, as the engine classifies its masters.
        let reject = TVHDRCapability.displayRejectionCode
        let av = "AVFoundationErrorDomain"
        let malformed = NSError(domain: "CoreMediaErrorDomain", code: -12642)
        precondition(reject(NSError(domain: av, code: -11868), []) == -11868, "-11868 is a display rejection")
        precondition(reject(NSError(domain: av, code: -11848), []) == -11848, "-11848 is a display rejection")
        precondition(reject(NSError(domain: av, code: -11800), []) == nil, "Other failures are not")
        precondition(reject(NSError(domain: NSURLErrorDomain, code: -1002), []) == nil, "A filtered master is about the playlist")
        precondition(reject(NSError(domain: NSURLErrorDomain, code: -11868), []) == nil, "The code must be from AVFoundation")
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
        precondition(intends("hls", false, nil, "base", [hdr, dv]), "The rendition the server opens with")
        precondition(intends("hls", false, nil, "base", [hdr, (id: "x", range: nil)]), "The HDR opening rendition can sit beside an unknown range")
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
