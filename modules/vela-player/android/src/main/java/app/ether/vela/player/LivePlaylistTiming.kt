package app.ether.vela.player

internal fun livePlaylistTargetUs(advertisedUs: Long, longestUs: Long): Long {
  if (advertisedUs <= 0 || longestUs <= 0) return advertisedUs
  val rounded = ((longestUs - 1) / 1_000_000 + 1) * 1_000_000
  return minOf(advertisedUs, rounded)
}

internal const val LIVE_START_BUFFER_US = 3_500_000L

internal fun buildsLiveReserve(advertisedUs: Long, targetUs: Long): Boolean =
  targetUs in 1..3_000_000 && targetUs < advertisedUs

/** Let a paced relay build reserve during playback. Once filled, tolerate the ordinary
 * segment-to-segment drop without changing speed again at every playlist refresh. */
internal class LiveBufferPace {
  private var building = true

  @Synchronized fun speed(bufferedUs: Long): Float {
    if (bufferedUs >= 7_500_000L) building = false
    if (bufferedUs < LIVE_START_BUFFER_US) building = true
    return if (building) 0.95f else 1f
  }
}
