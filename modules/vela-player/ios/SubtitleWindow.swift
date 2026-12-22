import Foundation
#if canImport(AetherEngine)
import AetherEngine
#endif

struct SubtitleWindow {
    struct Cue {
        let start: Double
        let end: Double
        let text: String
        let alignment: Int?
        let position: CGPoint?
    }

    let origin: Double

    static func cueTime(sourceTime: Double, positioningAt target: Double?, delay: Double) -> Double {
        (target ?? sourceTime) - delay
    }

    static func playbackCueTime(sourceTime: Double, mediaTime: Double, positioningAt target: Double?,
                                delay: Double, titleOrigin: Double?) -> Double {
        guard let titleOrigin else {
            // Aether's embedded cues are in source PTS. Seek targets are item positions,
            // so wait for the source clock instead of using the target as a cue position.
            return target == nil ? sourceTime - delay : .nan
        }
        return (target ?? mediaTime) + titleOrigin - delay
    }

    func cursor(mediaTime: Double) -> Int64 {
        Int64(max(0, (mediaTime + origin) * 1000).rounded(.down))
    }

    static func url(_ source: URL, from: Int64) -> URL? {
        guard var target = URLComponents(url: source, resolvingAgainstBaseURL: false),
              ["http", "https"].contains(target.scheme?.lowercased() ?? ""),
              target.user == nil, target.password == nil else { return nil }
        var query = (target.percentEncodedQuery ?? "").split(separator: "&").filter {
            $0.split(separator: "=", maxSplits: 1).first?.removingPercentEncoding != "from_ms"
        }.map(String.init)
        query.append("from_ms=\(from)")
        target.percentEncodedQuery = query.joined(separator: "&")
        return target.url
    }

    func cues(_ data: Data) throws -> [Cue] {
        let document = String(decoding: data, as: UTF8.self)
            .replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
            .trimmingCharacters(in: CharacterSet(charactersIn: "\u{FEFF}"))
        let blocks = document.components(separatedBy: "\n\n")
        let header = blocks.first?.components(separatedBy: "\n").first ?? ""
        guard header == "WEBVTT" || header.hasPrefix("WEBVTT ") || header.hasPrefix("WEBVTT\t") else {
            throw URLError(.cannotDecodeContentData)
        }
        return blocks.dropFirst().compactMap { block in
            let lines = block.split(separator: "\n")
            guard let first = lines.first,
                  first != "STYLE", first != "REGION", first != "NOTE", !first.hasPrefix("NOTE ") else { return nil }
            let timingIndex = first.contains("-->") ? 0 : 1
            guard lines.indices.contains(timingIndex) else { return nil }
            let timing = lines[timingIndex].components(separatedBy: "-->")
            guard timing.count == 2, let start = Self.seconds(timing[0]) else { return nil }
            let fields = timing[1].split(whereSeparator: \.isWhitespace)
            guard let endToken = fields.first,
                  let end = Self.seconds(String(endToken)), end > start else { return nil }
            var text = lines.dropFirst(timingIndex + 1).joined(separator: "\n")
                .replacingOccurrences(of: "<[^>]*>", with: "", options: .regularExpression)
            for (entity, character) in [("&lt;", "<"), ("&gt;", ">"), ("&nbsp;", "\u{00a0}"),
                                         ("&lrm;", "\u{200e}"), ("&rlm;", "\u{200f}"), ("&amp;", "&")] {
                text = text.replacingOccurrences(of: entity, with: character)
            }
            guard !text.isEmpty else { return nil }
            let settings = fields.dropFirst()
            guard !settings.contains("vertical:rl"), !settings.contains("vertical:lr") else {
                return Cue(start: start - origin, end: end - origin, text: text, alignment: nil, position: nil)
            }
            let line = Self.setting("line:", in: settings)
            let y = line.flatMap(Self.fraction)
            let x = Self.setting("position:", in: settings).flatMap(Self.fraction) ?? 0.5
            let top = y.map { $0 < 0.5 } ?? line.flatMap { Int($0) }.map { $0 >= 0 }
            return Cue(start: start - origin, end: end - origin, text: text,
                       alignment: top.map { $0 ? 8 : 2 }, position: y.map { CGPoint(x: x, y: $0) })
        }
    }

    private static func setting(_ name: String, in fields: ArraySlice<Substring>) -> Substring? {
        fields.first(where: { $0.hasPrefix(name) })?.dropFirst(name.count).split(separator: ",").first
    }

    private static func fraction(_ value: Substring) -> Double? {
        guard value.hasSuffix("%"), let percent = Double(value.dropLast()), (0...100).contains(percent) else { return nil }
        return percent / 100
    }

    private static func seconds(_ token: String) -> Double? {
        let parts = token.trimmingCharacters(in: .whitespaces).split(separator: ":")
        guard parts.count == 2 || parts.count == 3,
              let minutes = Int(parts[parts.count - 2]), minutes >= 0, minutes < 60,
              let seconds = Double(parts[parts.count - 1]), seconds >= 0, seconds < 60 else { return nil }
        let hours = parts.count == 3 ? Int(parts[0]) : 0
        guard let hours, hours >= 0 else { return nil }
        return Double(hours) * 3600 + Double(minutes) * 60 + seconds
    }
}

struct SubtitleWindowPolling {
    private static let windowLength: Int64 = 120_000
    private(set) var windowStart: Int64?
    private var landingCursor: Int64?
    private var failures = 0
    private var nextPoll: TimeInterval = 0
    // Ether marks whole-track responses complete regardless of the requested cursor.
    private var complete = false
    private(set) var failed = false

    mutating func nextRead(at cursor: Int64, now: TimeInterval, inFlight: Bool) -> (from: Int64, replacesWindow: Bool)? {
        guard !complete else { return nil }
        // A landing can precede the first rendered frame. Give that frame its own read and budget.
        let movedAfterLanding = landingCursor.map { cursor != $0 } ?? false
        let outside = windowStart.map { cursor < $0 || cursor - $0 >= Self.windowLength } ?? false
        let replacesWindow = outside || movedAfterLanding
        if replacesWindow { resetWindow() }
        guard (!inFlight || replacesWindow), isDue(at: now) else { return nil }
        windowStart = cursor
        return (cursor, replacesWindow)
    }

    func isDue(at now: TimeInterval) -> Bool { !complete && now >= nextPoll }

    mutating func received(complete: Bool, at now: TimeInterval) {
        failures = 0
        failed = false
        nextPoll = now + 1
        self.complete = complete
    }

    mutating func refused(_ error: NSError, at now: TimeInterval) {
        if !failed, error.domain == "VelaMediaHTTP", error.code == 503, failures < 3 {
            nextPoll = now + Double(1 << failures)
            failures += 1
        } else {
            failed = true
            nextPoll = now + 30
        }
    }

    @discardableResult
    mutating func resetWindow(reload: Bool = false, landingAt cursor: Int64? = nil) -> Bool {
        guard reload || !complete else { return false }
        self = Self()
        landingCursor = cursor
        return true
    }
}

#if canImport(AetherEngine)
@MainActor
final class WindowedSubtitles {
    private let source: URL
    private let access: VelaMediaAuth?
    private let timeline: SubtitleWindow
    private var request: ScopedMediaRequest?
    private var polling = SubtitleWindowPolling()
    var failed: Bool { polling.failed }
    var waitingForCues: Bool { request != nil && cues.isEmpty }
    var requestedCursor: Int64? { polling.windowStart }
    private(set) var cues: [SubtitleCue] = []

    init(url: URL, origin: Double, access: VelaMediaAuth?) {
        source = url
        timeline = SubtitleWindow(origin: origin)
        self.access = access
    }

    func reset(reload: Bool = false, landingAt mediaTime: Double? = nil) {
        let cursor = mediaTime.flatMap { $0.isFinite ? timeline.cursor(mediaTime: $0) : nil }
        if polling.resetWindow(reload: reload, landingAt: cursor) { discardWindow() }
    }

    private func discardWindow() {
        request?.cancel()
        request = nil
        cues = []
    }

    func poll(mediaTime: Double, changed: @escaping @MainActor () -> Void) {
        guard mediaTime.isFinite else { return }
        let cursor = timeline.cursor(mediaTime: mediaTime)
        guard let read = polling.nextRead(at: cursor, now: ProcessInfo.processInfo.systemUptime,
                                         inFlight: request != nil) else { return }
        if read.replacesWindow { discardWindow() }
        guard let url = SubtitleWindow.url(source, from: read.from) else {
            polling.refused(URLError(.badURL) as NSError, at: ProcessInfo.processInfo.systemUptime)
            changed()
            return
        }
        let operation = ScopedMediaRequest(url: url, access: access, offset: nil, count: 8 * 1024 * 1024)
        request = operation
        let timeline = timeline
        DispatchQueue.global(qos: .utility).async { [weak self] in
            let result = Result {
                let response = try operation.run()
                return (try timeline.cues(response.data), response.subtitleComplete)
            }
            Task { @MainActor [weak self] in
                guard let self, self.request === operation else { return }
                self.request = nil
                let now = ProcessInfo.processInfo.systemUptime
                switch result {
                case .success(let (parsed, complete)):
                    self.polling.received(complete: complete, at: now)
                    self.cues = parsed.enumerated().map { index, cue in
                        let placement = cue.alignment.map { SubtitleTextPlacement(alignment: $0, position: cue.position) }
                        return SubtitleCue(id: index, startTime: cue.start, endTime: cue.end, body: .text(cue.text), placement: placement)
                    }
                case .failure(let error):
                    self.polling.refused(error as NSError, at: now)
                    guard self.failed else { return }
                    self.cues = []
                }
                changed()
            }
        }
    }
}
#endif
