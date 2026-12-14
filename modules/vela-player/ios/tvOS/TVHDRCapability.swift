import Foundation

enum TVHDRCapability {
    static func permitsHDR(eligible: Bool, matching: Bool?, current: CGFloat?, potential: CGFloat?) -> Bool {
        // With no key window yet, wait for a display probe before declaring HDR.
        guard eligible, let matching else { return false }
        if matching { return true }

        // When the output is fixed, a connected HDR sink alone is insufficient.
        // Current EDR can provide positive evidence even if potential EDR reports unity.
        return (current ?? 1) > 1 || (potential ?? 1) > 1
    }
}
