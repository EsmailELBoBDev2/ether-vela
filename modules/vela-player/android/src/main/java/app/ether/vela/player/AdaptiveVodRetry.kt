package app.ether.vela.player

internal class AdaptiveVodRetry(private val policy: AdaptiveVodPolicy) {
  private var holdUntilMs = 0L
  private var failedBitrate = 0
  private var capUntilMs = 0L
  var lowerCap = Int.MAX_VALUE
    private set

  fun holding(nowMs: Long): Boolean = nowMs < holdUntilMs

  fun allowsUpgrade(nowMs: Long, bitrate: Int): Boolean =
    !holding(nowMs) && (nowMs >= capUntilMs || bitrate < failedBitrate)

  fun retreat(nowMs: Long, lowerBitrate: Int?, failedUpgrade: Int? = null): Boolean {
    // A stall on the bottom rung has nowhere to retreat. Keep measuring recovery.
    if (lowerBitrate == null) return false
    lowerCap = if (holding(nowMs)) minOf(lowerCap, lowerBitrate) else lowerBitrate
    holdUntilMs = nowMs + if (failedUpgrade == null) policy.holdAfterStallMs else policy.upgradeRetryCooldownMs
    if (failedUpgrade != null) {
      failedBitrate = failedUpgrade
      capUntilMs = holdUntilMs + policy.upgradeDownloadMs
    }
    return true
  }

  fun selected(nowMs: Long, bitrate: Int) {
    if (holding(nowMs)) lowerCap = minOf(lowerCap, bitrate)
  }
}
