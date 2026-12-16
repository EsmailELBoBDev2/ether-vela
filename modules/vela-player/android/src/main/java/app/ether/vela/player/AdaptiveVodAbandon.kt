package app.ether.vela.player

/** One history per prepared item. Failed and canceled loads never warm a rendition. */
internal class AdaptiveVodAbandon(private val policy: AdaptiveVodPolicy) {
  private val completed = mutableSetOf<String>()

  @Synchronized fun loaded(renditionId: String?, bytes: Long) {
    if (renditionId != null && bytes > 0) completed.add(renditionId)
  }

  @Synchronized fun hasLoaded(renditionId: String?): Boolean = renditionId in completed

  @Synchronized fun shouldAbandon(renditionId: String?, durationUs: Long, targetDurationUs: Long, elapsedMs: Long): Boolean {
    if (durationUs <= 0) return false
    val warmWindowUs = durationUs * policy.abandonAfterDurationMultiple
    val windowUs = if (renditionId in completed) warmWindowUs else maxOf(
      warmWindowUs, targetDurationUs.coerceAtLeast(0) * policy.coldStartTargetMultiple, policy.coldStartMinMs * 1000,
    )
    return elapsedMs * 1000.0 > windowUs
  }
}
