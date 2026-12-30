package app.ether.vela.player

/** Recovery selects only server-advertised paths, once per path and session. */
internal class PathRecovery {
  private var session = ""
  private val refused = mutableSetOf<String>()
  private val requested = mutableSetOf<String>()
  private var prepared = false
  private data class Pending(val key: String, val source: Int, val seek: Int, val prepare: Boolean)
  private var pending: Pending? = null

  fun waiting(plan: PlaybackPlan) = session == plan.sessionId &&
    pending?.source == plan.sourceGeneration && pending?.seek == plan.seekGeneration

  fun preparing(plan: PlaybackPlan) = waiting(plan) && pending?.prepare == true

  fun retire() { pending = null }

  fun refuse(result: Map<String, Any?>, plan: PlaybackPlan): List<String>? {
    val request = pending ?: return null
    if (!waiting(plan) || result["idempotencyKey"] != request.key || result["sessionId"] != session ||
      result.int("sourceGeneration") != request.source || result.int("seekGeneration") != request.seek) return null
    retire()
    return (result["smallerPathIds"] as? List<*>)?.filterIsInstance<String>().orEmpty()
  }

  private fun request(fields: Map<String, Any?>, plan: PlaybackPlan, prepare: Boolean = false): Map<String, Any?> {
    val key = java.util.UUID.randomUUID().toString()
    pending = Pending(key, plan.sourceGeneration, plan.seekGeneration, prepare)
    return fields + ("idempotencyKey" to key)
  }
  private var liveRecoveryAt = Long.MIN_VALUE

  fun next(plan: PlaybackPlan, position: Double, smaller: List<String> = emptyList()): Map<String, Any?>? {
    adopt(plan)
    refused.add(plan.selectedPathId)
    val path = alternate(plan, smaller)
    if (path != null) {
      requested.add(path.id)
      return request(mapOf("kind" to "switch", "pathId" to path.id, "atSeconds" to position.coerceAtLeast(0.0)), plan)
    }
    if (!prepared && plan.fallbackState == "idle") {
      prepared = true
      return request(mapOf("kind" to "prepare-fallback", "maxBitrate" to 20_000_000), plan, prepare = true)
    }
    return null
  }

  /** Trial rejection requires an untried path that re-encodes the video. */
  fun canRejectTrial(plan: PlaybackPlan): Boolean {
    adopt(plan)
    return plan.selectedPath?.kind != "transcode" && alternate(plan)?.kind == "transcode"
  }

  private fun alternate(plan: PlaybackPlan, smaller: List<String> = emptyList()): PlanPath? {
    val candidates = plan.paths.filter {
      it.id != plan.selectedPathId && it.id !in refused && it.id !in requested &&
        it.readiness in listOf("ready", "on-demand")
    }
    return smaller.firstNotNullOfOrNull { id -> candidates.firstOrNull { it.id == id } }
      ?: candidates.firstOrNull { it.kind == "transcode" } ?: candidates.firstOrNull()
  }

  private fun adopt(plan: PlaybackPlan) {
    if (session != plan.sessionId) {
      session = plan.sessionId
      refused.clear()
      requested.clear()
      prepared = false
      retire()
      liveRecoveryAt = Long.MIN_VALUE
    }
  }

  /** Expired segments cannot be replayed. Resume near the oldest available point,
   * never the live edge, and bound repeated failures while a playlist refreshes. */
  fun liveWindowPosition(plan: PlaybackPlan, windowSeconds: Double, nowMs: Long): Double? {
    adopt(plan)
    if (!plan.live || !windowSeconds.isFinite() || windowSeconds <= 0.0) return null
    if (liveRecoveryAt != Long.MIN_VALUE && nowMs - liveRecoveryAt < 5000) return null
    liveRecoveryAt = nowMs
    return minOf(6.0, windowSeconds / 4.0)
  }

  fun awaitsFallback(plan: PlaybackPlan) = session == plan.sessionId && prepared && plan.selectedPathId in refused
}
