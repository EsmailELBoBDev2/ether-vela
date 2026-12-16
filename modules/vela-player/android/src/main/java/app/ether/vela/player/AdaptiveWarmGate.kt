package app.ether.vela.player

import java.util.concurrent.atomic.AtomicInteger

internal class AdaptiveWarmGate(private val policy: AdaptiveVodPolicy) {
  data class Hint(val variant: Int, val attempt: Int)
  private data class Request(val hint: Hint, val at: Long, var admitted: Boolean? = null)
  private val requests = mutableMapOf<Int, Request>()

  @Synchronized fun hint(variant: Int, speed: Double?, now: Long): Hint? {
    if (speed == null || speed < policy.minRungSpeed) return null
    if (variant in requests) return null
    return Hint(variant, nextAttempt.incrementAndGet()).also { requests[variant] = Request(it, now) }
  }

  @Synchronized fun resolve(variant: Int, attempt: Int, admitted: Boolean) {
    requests[variant]?.takeIf { it.hint.attempt == attempt && it.admitted == null }?.admitted = admitted
  }

  @Synchronized fun waitForInitMs(variant: Int?, now: Long, bufferMs: Double, reserveMs: Long): Double {
    val request = variant?.let { requests[it] } ?: return 0.0
    return if (request.admitted == null)
      minOf((policy.warmInitWaitMs - (now - request.at)).toDouble(), bufferMs - reserveMs).coerceAtLeast(0.0) else 0.0
  }

  @Synchronized fun hintAgeMs(variant: Int, now: Long): Long? =
    requests[variant]?.let { now - it.at }

  @Synchronized fun switchBufferMs(variant: Int?, speed: Double?, segmentMs: Long, height: Int, now: Long): Long {
    val legacy = policy.rungSwitchBufferMs(true, null, segmentMs, height)
    val request = variant?.let { requests[it] }
    // Pending, refused and expired hints all leave the legacy switch available.
    return if (request?.admitted == true && now - request.at < policy.warmWindowMs)
      minOf(legacy, policy.rungSwitchBufferMs(true, speed, segmentMs, height)) else legacy
  }

  @Synchronized fun reset() { requests.clear() }

  companion object {
    private val nextAttempt = AtomicInteger()
  }
}
