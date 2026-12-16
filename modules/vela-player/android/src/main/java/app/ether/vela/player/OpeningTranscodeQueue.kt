package app.ether.vela.player

/** Allows the first encoder switch to load at the queue end while the opening cap is active. */
internal class OpeningTranscodeQueue(private val policy: AdaptiveVodPolicy) {
  private var upgradePositionUs: Long? = null

  fun allowUpgradeLoad(positionUs: Long, bufferMs: Double, reserveMs: Long?): Boolean {
    if (reserveMs == null || !policy.canCommitUpgrade(bufferMs, reserveMs)) return false
    // HLS may need to load the target playlist and retry this boundary before
    // starting the media request. Once the boundary advances, the cap applies again.
    val admitted = upgradePositionUs
    if (admitted != null) return positionUs == admitted
    upgradePositionUs = positionUs
    return true
  }
}
