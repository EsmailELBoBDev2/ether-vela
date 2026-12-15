package app.ether.vela.player

import androidx.media3.datasource.DataSpec

internal class AdaptiveVodThroughput(private val policy: AdaptiveVodPolicy) {
  // HLS carries the same DataSpec from the initial open to the load event. Remainder
  // requests after a partial failure use a subrange and cannot stand in for the whole segment.
  private val pending = LinkedHashMap<DataSpec, Double>()
  private var generation = 0L
  private data class Sample(val completedMs: Long, val rateBps: Double)
  private val samples = ArrayDeque<Sample>()
  private var firstSampleMs = 0L
  @Volatile var upgradeBudgetBps = 0.0
    private set

  @Synchronized fun open(spec: DataSpec): MediaBodyTransfer {
    val openedIn = generation
    pending.remove(spec)
    return MediaBodyTransfer { bytes, bodyMs -> complete(spec, openedIn, bytes, bodyMs) }
  }

  @Synchronized private fun complete(spec: DataSpec, openedIn: Long, bytes: Long, bodyMs: Double) {
    // Match the web segment estimator's minimum useful body size and read interval.
    if (openedIn != generation || bytes < 16_384 || bodyMs < 1) return
    if (pending.size >= 32) pending.remove(pending.keys.first())
    pending[spec] = bytes * 8000.0 / bodyMs
  }

  @Synchronized fun loaded(spec: DataSpec, completedMs: Long) {
    val rate = pending.remove(spec) ?: return
    val windowMs = policy.upgradeDownloadMs
    if (samples.isEmpty() || completedMs - samples.last().completedMs > windowMs) {
      samples.clear()
      firstSampleMs = completedMs
    }
    // Use elapsed observation time for the window. On a fast LAN, accumulating
    // 12 seconds of body reads could require most of the movie.
    while (samples.isNotEmpty() && completedMs - samples.first().completedMs > windowMs) samples.removeFirst()
    samples.addLast(Sample(completedMs, rate))
    upgradeBudgetBps = if (samples.size >= 2 && completedMs - firstSampleMs >= windowMs) {
      samples.minOf { it.rateBps } * policy.bandwidthFraction
    } else 0.0
  }

  @Synchronized fun clear() {
    generation++
    pending.clear()
    samples.clear()
    upgradeBudgetBps = 0.0
  }
}
