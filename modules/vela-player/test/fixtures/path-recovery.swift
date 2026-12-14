import Foundation

func plan(_ session: String = "session", selected: String = "original", fallback: String = "idle", paths: [(String, String, String)] = [("original", "direct", "ready")]) -> VelaPlan {
    VelaPlan.decode([
        "sessionId": session, "revision": 1, "sourceGeneration": 2, "seekGeneration": 3,
        "positionSeconds": 42, "selectedPathId": selected,
        "paths": paths.map { ["id": $0.0, "kind": $0.1, "readiness": $0.2, "transport": "hls"] },
        "audioTracks": [], "subtitleTracks": [], "fallback": ["state": fallback],
    ])!
}

func originalPlan(url: String) -> VelaPlan {
    VelaPlan.decode([
        "sessionId": "session", "revision": 1, "sourceGeneration": 0, "seekGeneration": 0,
        "positionSeconds": 0, "durationSeconds": 5_400, "selectedPathId": "original",
        "paths": [["id": "original", "kind": "direct", "readiness": "ready",
                   "transport": "file", "url": url, "original": true]],
        "audioTracks": [], "subtitleTracks": [],
    ])!
}

@main struct Probe {
    static func main() {
        var recovery = PathRecovery()
        let available = [("original", "direct", "ready"), ("hls", "transcode", "on-demand")]
        let command = recovery.next(plan(paths: available), at: 123)!
        precondition(command["kind"] as? String == "switch")
        precondition(command["pathId"] as? String == "hls")
        precondition(command["atSeconds"] as? Double == 123)
        precondition(recovery.next(plan(selected: "hls", fallback: "unsupported", paths: available), at: 123) == nil)
        // A new session may try the same path IDs again.
        precondition(recovery.next(plan("new", paths: available), at: 0)?["pathId"] as? String == "hls")
        var lazy = PathRecovery()
        precondition(lazy.next(plan(), at: 0)?["kind"] as? String == "prepare-fallback")
        precondition(lazy.next(plan(), at: 0) == nil)
        precondition(lazy.awaitsFallback(plan(fallback: "preparing")))
        precondition(lazy.next(plan(fallback: "ready", paths: available), at: 42)?["pathId"] as? String == "hls")
        var unavailable = PathRecovery()
        precondition(unavailable.next(plan(fallback: "capacity"), at: 42) == nil)
        precondition(unavailable.next(plan(paths: [("original", "direct", "ready"), ("bad", "transcode", "unavailable")]), at: 42)?["kind"] as? String == "prepare-fallback")
        // The local file ends at 32 s even though the catalogue lists a 90-minute runtime.
        let download = originalPlan(url: "file:///offline/title.mp4")
        precondition(download.selectedPath?.isOriginalFile == true)
        precondition(!download.streamedOriginalEndedEarly(at: 32))
        let relativeStream = originalPlan(url: "/vela/v0/sessions/media/original")
        precondition(relativeStream.streamedOriginalEndedEarly(at: 32))
        let absoluteStream = originalPlan(url: "https://example.test/videos/original")
        precondition(absoluteStream.streamedOriginalEndedEarly(at: 32))
        precondition(!absoluteStream.streamedOriginalEndedEarly(at: 5_398))
        print("path recovery passed")
    }
}
