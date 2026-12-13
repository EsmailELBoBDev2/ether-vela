import Foundation

@main
struct TVHDRCapabilityProbe {
    static func main() {
        let permitsHDR = TVHDRCapability.permitsHDR

        precondition(!permitsHDR(false, true, 2, 2), "An ineligible output cannot use HDR")
        precondition(!permitsHDR(true, nil, nil, nil), "A cold probe needs a key window")
        precondition(permitsHDR(true, true, 1, 1), "The system can switch from SDR when matching is enabled")
        precondition(!permitsHDR(true, false, 1, 1), "A fixed SDR output must stay SDR")
        precondition(permitsHDR(true, false, 2, 1), "Current EDR can identify a fixed HDR output")
        precondition(permitsHDR(true, false, 1, 2), "Keep the configured output's potential EDR")
        precondition(!permitsHDR(true, false, nil, nil), "Unknown headroom does not establish HDR output")
    }
}
