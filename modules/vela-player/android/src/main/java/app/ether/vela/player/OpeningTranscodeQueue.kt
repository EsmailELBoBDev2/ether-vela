package app.ether.vela.player

/** Allows the first encoder switch to load at the queue end while the opening cap is active. */
internal class OpeningTranscodeQueue(private val policy: AdaptiveVodPolicy) {
  private var upgradePositionUs: Long? = null
  private var allowedPositionUs: Long? = null
  var pauseStartedAtMs: Long? = null
    private set

  fun pauseForSample(nowMs: Long, bufferMs: Double, hasUsefulBody: Boolean): Boolean {
    if (hasUsefulBody || bufferMs < policy.unopenedUpgradeBufferMs) return false
    val started = pauseStartedAtMs
    if (started != null) return nowMs - started < 350
    // One chance for the encoder to get ahead, after we've banked about one
    // cold-start reserve. At larger buffers the ordinary opening cap suffices.
    val reserve = policy.legacyTranscodeBufferMs
    if (bufferMs < reserve - policy.openingQueueMarginMs || bufferMs > reserve + policy.openingQueueMarginMs) return false
    pauseStartedAtMs = nowMs
    return true
  }

  fun allowUpgradeLoad(positionUs: Long, bufferMs: Double, reserveMs: Long?): Boolean {
    if (reserveMs == null || !policy.canCommitUpgrade(bufferMs, reserveMs)) return false
    // Load control can reopen before selection sees the warm reply. An extra old-rung
    // load in that window must not spend the forward-load allowance.
    val selected = upgradePositionUs
    if (selected != null) return positionUs == selected
    allowedPositionUs = positionUs
    return true
  }

  fun upgradeSelected() {
    // HLS may load the playlist and retry this boundary before requesting media.
    if (upgradePositionUs == null) upgradePositionUs = allowedPositionUs
  }
}
