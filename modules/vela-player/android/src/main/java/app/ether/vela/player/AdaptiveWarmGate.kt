package app.ether.vela.player

import java.util.concurrent.atomic.AtomicInteger

internal class AdaptiveWarmGate(private val policy: AdaptiveVodPolicy) {
  data class Hint(val variant: Int, val attempt: Int)
  private data class Request(val hint: Hint, val at: Long, var admitted: Boolean? = null)
  private var request: Request? = null

  @Synchronized fun hint(variant: Int, speed: Double?, now: Long): Hint? {
    if (speed == null || speed < policy.minRungSpeed) return null
    val last = request
    if (last != null && last.hint.variant == variant &&
      now - last.at < if (last.admitted == false) policy.upgradeRetryCooldownMs else policy.warmWindowMs) return null
    return Hint(variant, nextAttempt.incrementAndGet()).also { request = Request(it, now) }
  }

  @Synchronized fun resolve(variant: Int, attempt: Int, admitted: Boolean) {
    request?.takeIf { it.hint == Hint(variant, attempt) && it.admitted == null }?.admitted = admitted
  }

  @Synchronized fun ready(variant: Int, now: Long): Boolean =
    request?.let { it.hint.variant == variant && it.admitted == true && now - it.at < policy.warmWindowMs } == true

  @Synchronized fun reset() { request = null }

  companion object {
    private val nextAttempt = AtomicInteger()
  }
}
