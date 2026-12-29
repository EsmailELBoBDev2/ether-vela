// Recovery uses the server's existing generation-aware session commands.
import Foundation

struct PathRecovery {
    private var session = ""
    private var refused = Set<String>()
    private var requested = Set<String>()
    private var prepared = false
    private var pending: (key: String, source: Int, seek: Int, prepare: Bool)?

    func waiting(_ plan: VelaPlan) -> Bool {
        session == plan.sessionId && pending?.source == plan.sourceGeneration && pending?.seek == plan.seekGeneration
    }

    func preparing(_ plan: VelaPlan) -> Bool { waiting(plan) && pending?.prepare == true }

    mutating func retire() { pending = nil }

    mutating func refuse(_ result: [String: Any], for plan: VelaPlan) -> [String]? {
        guard waiting(plan), let pending, result["idempotencyKey"] as? String == pending.key,
              result["sessionId"] as? String == session,
              result["sourceGeneration"] as? Int == pending.source,
              result["seekGeneration"] as? Int == pending.seek else { return nil }
        retire()
        return result["smallerPathIds"] as? [String] ?? []
    }

    private mutating func request(_ fields: [String: Any], on plan: VelaPlan, prepare: Bool = false) -> [String: Any] {
        let key = UUID().uuidString.lowercased()
        pending = (key, plan.sourceGeneration, plan.seekGeneration, prepare)
        return fields.merging(["idempotencyKey": key]) { _, key in key }
    }

    mutating func next(_ plan: VelaPlan, at position: Double, smaller: [String] = []) -> [String: Any]? {
        if session != plan.sessionId {
            self = PathRecovery()
            session = plan.sessionId
        }
        refused.insert(plan.selectedPathId)
        let candidates = plan.paths.filter {
            !refused.contains($0.id) && !requested.contains($0.id) &&
            ($0.readiness == "ready" || $0.readiness == "on-demand")
        }
        let preferred = smaller.lazy.compactMap { id in candidates.first { $0.id == id } }.first
        if let path = preferred ?? candidates.first(where: { $0.kind == "transcode" }) ?? candidates.first {
            requested.insert(path.id)
            return request(["kind": "switch", "pathId": path.id, "atSeconds": max(0, position)], on: plan)
        }
        if !prepared, plan.fallback?.state == "idle" {
            prepared = true
            return request(["kind": "prepare-fallback", "maxBitrate": 20_000_000], on: plan, prepare: true)
        }
        return nil
    }

    func awaitsFallback(_ plan: VelaPlan) -> Bool {
        session == plan.sessionId && prepared && refused.contains(plan.selectedPathId)
    }
}
