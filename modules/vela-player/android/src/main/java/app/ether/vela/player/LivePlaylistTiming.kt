package app.ether.vela.player

internal fun livePlaylistTargetUs(advertisedUs: Long, longestUs: Long): Long {
  if (advertisedUs <= 0 || longestUs <= 0) return advertisedUs
  val rounded = ((longestUs - 1) / 1_000_000 + 1) * 1_000_000
  return minOf(advertisedUs, rounded)
}

/** A short startup segment can be followed by longer segments as the relay settles. */
internal fun livePlaylistStartupReserveUs(advertisedUs: Long, targetUs: Long): Long =
  if (targetUs in 1..3_000_000 && targetUs < advertisedUs) 7_000_000L else 0L
