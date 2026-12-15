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
  data class Estimate(val latestBps: Double, val confirmedBps: Double, val sustainedBps: Double, val downgradeBps: Double)
  @Volatile private var estimate = Estimate(0.0, 0.0, 0.0, 0.0)
  @Volatile private var sampledAtMs = 0L
  val upgradeBudgetBps get() = estimate.sustainedBps * policy.bandwidthFraction

  @Synchronized fun snapshot(nowMs: Long): Estimate =
    if (nowMs - sampledAtMs <= policy.upgradeDownloadMs) estimate else Estimate(0.0, 0.0, 0.0, 0.0)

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

  @Synchronized fun loaded(spec: DataSpec, completedMs: Long): Double? {
    val rate = pending.remove(spec) ?: return null
    val windowMs = policy.upgradeDownloadMs
    if (samples.isEmpty() || completedMs - samples.last().completedMs > windowMs) {
      samples.clear()
      firstSampleMs = completedMs
    }
    // Use elapsed observation time for the window. On a fast LAN, accumulating
    // 12 seconds of body reads could require most of the movie.
    while (samples.isNotEmpty() && completedMs - samples.first().completedMs > windowMs) samples.removeFirst()
    val previous = samples.lastOrNull()?.rateBps ?: 0.0
    samples.addLast(Sample(completedMs, rate))
    val sustained = if (samples.size >= 2 && completedMs - firstSampleMs >= windowMs) {
      samples.minOf { it.rateBps }
    } else 0.0
    estimate = Estimate(rate, minOf(previous, rate), sustained, if (previous > 0) maxOf(previous, rate) else 0.0)
    sampledAtMs = completedMs
    return estimate.confirmedBps.takeIf { it > 0 }
  }

  @Synchronized fun clear() {
    generation++
    pending.clear()
    samples.clear()
    estimate = Estimate(0.0, 0.0, 0.0, 0.0)
  }
}
