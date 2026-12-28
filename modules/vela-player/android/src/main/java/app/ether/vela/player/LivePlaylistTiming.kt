package app.ether.vela.player

internal fun livePlaylistTargetUs(advertisedUs: Long, longestUs: Long): Long {
  if (advertisedUs <= 0 || longestUs <= 0) return advertisedUs
  val rounded = ((longestUs - 1) / 1_000_000 + 1) * 1_000_000
  return minOf(advertisedUs, rounded)
}
