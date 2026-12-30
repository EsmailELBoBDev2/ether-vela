import Foundation

// The report lists output preferences supplied by the engine.
struct PlaybackPreferences {
    static let current = PlaybackPreferences()
    static let available: [String] = []
    let values: [String: String] = [:]
}

func plan(_ session: String = "session", revision: Int = 1, source: Int = 2, selected: String = "original", fallback: String = "idle", paths: [(String, String, String)] = [("original", "direct", "ready")]) -> VelaPlan {
    VelaPlan.decode([
        "sessionId": session, "revision": revision, "sourceGeneration": source, "seekGeneration": 3,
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
        // A refused conversion can try the other path once, even when both are transcodes.
        let conversions = [("hls", "transcode", "ready"), ("f4k", "transcode", "ready")]
        for (first, other) in [("f4k", "hls"), ("hls", "f4k")] {
            var retry = PathRecovery()
            let refused = plan(selected: first, fallback: "unsupported", paths: conversions)
            let next = retry.next(refused, at: 42)
            precondition(next?["kind"] as? String == "switch" && next?["pathId"] as? String == other)
            precondition(next?["atSeconds"] as? Double == 42)
            precondition(retry.next(plan(selected: other, fallback: "unsupported", paths: conversions), at: 42) == nil)
        }
        let offered = plan(paths: available + [
            ("larger", "transcode", "on-demand"), ("720p", "transcode", "ready"), ("1080p", "transcode", "on-demand"),
        ])
        var refusedSwitch = PathRecovery()
        let firstSwitch = refusedSwitch.next(offered, at: 42)!
        precondition(firstSwitch["pathId"] as? String == "hls")
        func result(_ command: [String: Any], _ smaller: [String], session: String = "session") -> [String: Any] {
            ["idempotencyKey": command["idempotencyKey"]!, "sessionId": session, "sourceGeneration": 2,
             "seekGeneration": 3, "smallerPathIds": smaller]
        }
        precondition(refusedSwitch.refuse(result(firstSwitch, ["1080p"], session: "old"), for: offered) == nil)
        precondition(refusedSwitch.refuse(result(firstSwitch, ["1080p"]), for: plan(source: 3)) == nil)
        let smaller = refusedSwitch.refuse(result(firstSwitch, ["1080p", "720p"]), for: offered)!
        let second = refusedSwitch.next(offered, at: 42, smaller: smaller)!
        precondition(second["pathId"] as? String == "1080p")
        precondition(refusedSwitch.refuse(result(firstSwitch, ["720p"]), for: offered) == nil)
        let rest = refusedSwitch.refuse(result(second, ["720p"]), for: offered)!
        precondition(refusedSwitch.next(offered, at: 42, smaller: rest)?["pathId"] as? String == "720p")
        precondition(refusedSwitch.next(offered, at: 42)?["pathId"] as? String == "larger")
        let prepare = refusedSwitch.next(offered, at: 42)!
        precondition(prepare["kind"] as? String == "prepare-fallback")
        precondition(refusedSwitch.preparing(offered))
        precondition(refusedSwitch.refuse(result(prepare, []), for: offered) == [])
        precondition(refusedSwitch.next(offered, at: 42) == nil)
        // A transient read remains retryable even when the same item reports a display refusal.
        let error = NSError(domain: "AVFoundationErrorDomain", code: -11868)
        let code = TVHDRCapability.displayRejectionCode(error, errorLogCodes: [503])!
        let status = mediaHTTPStatus(code: 503, comment: nil)!
        precondition(transientMediaHTTPStatus(status) && mediaRetryWait(attempt: 0, elapsed: 0, retryAfter: nil) == 1)
        let fact: [String: Any] = ["code": code, "eligible": true, "switching": false]
        var events = [[String: Any]]()
        let report = PlayerReport(snapshot: { _ in }, observation: { _ in }, error: { events.append($0) },
                                  sessionCommand: { events.append($0) })
        var paths = PathRecovery()
        let first = plan(selected: "hls", paths: conversions)
        let preparing = plan(revision: 2, source: 3, selected: "f4k",
                             paths: [("hls", "transcode", "ready"), ("f4k", "transcode", "preparing")])
        let last = plan(revision: 3, source: 3, selected: "f4k", paths: conversions)
        report.adopt(first, newSession: true)
        report.bindSource(first, path: first.selectedPath!)
        report.sessionCommand(paths.next(first, at: 42)!, displayRefusal: fact)
        let switched = events[0]["command"] as! [String: Any]
        precondition(switched["pathId"] as? String == "f4k" && switched["displayRefusal"] == nil)
        report.adopt(preparing, newSession: false)
        report.sessionCommand(paths.next(preparing, at: 42)!, displayRefusal: fact)
        precondition((events[1]["command"] as? [String: Any])?["kind"] as? String == "prepare-fallback")
        precondition(paths.next(last, at: 42) == nil)
        report.adopt(last, newSession: false)
        report.bindSource(last, path: last.selectedPath!)
        var state = PlayerState()
        state.failure = "No playable path"
        state.failureKind = "decoder"
        report.publish(state, seekTarget: nil, force: true, displayRefusal: fact)
        precondition(events.count == 3 && events[2]["kind"] as? String == "decoder")
        for (index, event) in events.enumerated() {
            let stamp = event["displayRefusal"] as! [String: Any]
            precondition(stamp["hasSource"] as? Bool == (index != 1))
            precondition(stamp["sessionId"] as? String == "session" && stamp["revision"] as? Int == index + 1)
            precondition(stamp["pathId"] as? String == (index == 0 ? "hls" : "f4k"))
            precondition(stamp["sourceGeneration"] as? Int == (index == 0 ? 2 : 3) && stamp["seekGeneration"] as? Int == 3)
            precondition(stamp["code"] as? Int == -11868 && stamp["eligible"] as? Bool == true && stamp["switching"] as? Bool == false)
        }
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
