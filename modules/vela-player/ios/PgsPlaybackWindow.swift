import Foundation

enum AppleSubtitleCapabilities {
    static let formats = ["webvtt", "srt", "ass", "ssa", "pgs", "tx3g", "dvbsub", "dvdsub"]
    static let windowFormats = ["pgs"]
}

/// The broker replay has already resolved palettes, objects and the title timeline.
/// Package those samples for AetherEngine's existing SUP sidecar decoder.
struct PgsPlaybackWindow: Equatable {
    struct Display: Equatable {
        let titleMs: Double
        let segments: String
    }

    let sessionId: String
    let sourceGeneration: Int
    let trackId: String
    let endMs: Double
    let displays: [Display]

    init?(_ fields: [String: Any]) {
        guard let sessionId = fields["sessionId"] as? String,
              let sourceGeneration = fields["sourceGeneration"] as? Int,
              let trackId = fields["trackId"] as? String,
              let endMs = fields["endMs"] as? Double, endMs.isFinite,
              let displays = fields["displays"] as? [[String: Any]]
        else { return nil }
        self.sessionId = sessionId
        self.sourceGeneration = sourceGeneration
        self.trackId = trackId
        self.endMs = endMs
        self.displays = displays.compactMap {
            guard let titleMs = $0["titleMs"] as? Double, titleMs.isFinite,
                  let segments = $0["segments"] as? String else { return nil }
            return Display(titleMs: titleMs, segments: segments)
        }
    }

    func sup(origin: Double) -> Data {
        var result = Data()
        var picture = [UInt8]()
        func append(_ segment: Data, at titleMs: Double) {
            var pts = UInt32(truncatingIfNeeded: Int64((max(0, titleMs - origin * 1000) * 90).rounded())).bigEndian
            result.append(contentsOf: [0x50, 0x47])
            withUnsafeBytes(of: &pts) { result.append(contentsOf: $0); result.append(contentsOf: $0) }
            result.append(segment)
        }
        for display in displays + [Display(titleMs: endMs, segments: "")] {
            if display.segments.isEmpty {
                guard !picture.isEmpty else { continue }
                var clear = picture
                clear[7] = 0
                clear[10] = 0
                append(Data([0x16, 0, 11] + clear), at: display.titleMs)
                append(Data([0x80, 0, 0]), at: display.titleMs)
                continue
            }
            guard let sample = Data(base64Encoded: display.segments) else { continue }
            var at = 0
            while at + 3 <= sample.count {
                let size = Int(sample[at + 1]) * 256 + Int(sample[at + 2])
                let end = at + 3 + size
                guard end <= sample.count else { break }
                if sample[at] == 0x16, size >= 11 {
                    picture = Array(sample[(at + 3)..<(at + 14)])
                }
                append(sample[at..<end], at: display.titleMs)
                at = end
            }
        }
        return result
    }
}
