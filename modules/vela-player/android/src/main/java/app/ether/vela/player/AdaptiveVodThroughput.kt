package app.ether.vela.player

import androidx.media3.datasource.DataSpec

internal class AdaptiveVodThroughput(private val policy: AdaptiveVodPolicy) {
  // HLS carries the same DataSpec from the initial open to the load event. Remainder
  // requests after a partial failure use a subrange and cannot stand in for the whole segment.
  private val pending = LinkedHashMap<DataSpec, Body>()
  private var generation = 0L
  @Volatile var latestBody: Body? = null
    private set
  private data class Sample(val completedMs: Long, val bitrate: Int, val rateBps: Double, val enoughForFirstUpgrade: Boolean)
  private val samples = ArrayDeque<Sample>()
  private var firstSampleMs = 0L
  data class Body(val bytes: Long, val durationMs: Double, val rateBps: Double, val headersMs: Double?, val paced: Boolean)
  data class Estimate(
    val latestBps: Double, val peakBps: Double, val sustainedBps: Double, val downgradeBps: Double,
    val usefulBodies: Int = 0,
  )
  @Volatile private var estimate = Estimate(0.0, 0.0, 0.0, 0.0)
  @Volatile private var sampledAtMs = 0L
  val upgradeBudgetBps get() = estimate.sustainedBps * policy.bandwidthFraction

  @Synchronized fun snapshot(nowMs: Long): Estimate =
    if (nowMs - sampledAtMs <= policy.upgradeDownloadMs) estimate else Estimate(0.0, 0.0, 0.0, 0.0)

  @Synchronized fun legacyUhdBudget(nowMs: Long, bitrate: Int): Double {
    val sameRung = samples.filter {
      it.bitrate == bitrate && it.enoughForFirstUpgrade && nowMs - it.completedMs <= policy.upgradeDownloadMs
    }
    return if (sameRung.size >= policy.legacyUhdBodySamples) sameRung.minOf { it.rateBps } * policy.bandwidthFraction else 0.0
  }

  @Synchronized fun open(spec: DataSpec): MediaBodyTransfer {
    val openedIn = generation
    pending.remove(spec)
    return MediaBodyTransfer { bytes, bodyMs, headersMs, paced -> complete(spec, openedIn, bytes, bodyMs, headersMs, paced) }
  }

  @Synchronized private fun complete(spec: DataSpec, openedIn: Long, bytes: Long, bodyMs: Double, headersMs: Double?, paced: Boolean) {
    // Match the web segment estimator's minimum useful body size and read interval.
    if (openedIn != generation) return
    val rate = if (bytes >= policy.bodySampleMinBytes && bodyMs > 0) bytes * 8000.0 / maxOf(bodyMs, 1.0) else 0.0
    if (pending.size >= 32) pending.remove(pending.keys.first())
    pending[spec] = Body(bytes, bodyMs, rate, headersMs, paced)
  }

  @Synchronized fun loaded(spec: DataSpec, completedMs: Long, bitrate: Int = 0): Body? {
    val body = pending.remove(spec) ?: return null
    val rate = body.rateBps
    if (rate <= 0 || body.paced) return body
    if (body.bytes >= policy.firstUpgradeMinBodyBytes) latestBody = body
    val windowMs = policy.upgradeDownloadMs
    if (samples.isEmpty() || completedMs - samples.last().completedMs > windowMs) {
      samples.clear()
      firstSampleMs = completedMs
    }
    // Use elapsed observation time for the window. On a fast LAN, accumulating
    // 12 seconds of body reads could require most of the movie.
    while (samples.isNotEmpty() && completedMs - samples.first().completedMs > windowMs) samples.removeFirst()
    samples.addLast(Sample(completedMs, bitrate, rate, body.bytes >= policy.firstUpgradeMinBodyBytes))
    val sustained = if (samples.size >= 2 && completedMs - firstSampleMs >= windowMs) {
      samples.minOf { it.rateBps }
    } else 0.0
    val useful = samples.filter { it.enoughForFirstUpgrade }
    val peak = useful.maxOfOrNull { it.rateBps } ?: 0.0
    // The first sub-second cuts can be only a few KB, dominated by read scheduling.
    val down = if (useful.size >= 2) maxOf(useful.last().rateBps, useful[useful.lastIndex - 1].rateBps) else 0.0
    estimate = Estimate(rate, peak, sustained, down, useful.size)
    sampledAtMs = completedMs
    return body
  }

  @Synchronized fun clear() {
    generation++
    latestBody = null
    pending.clear()
    samples.clear()
    estimate = Estimate(0.0, 0.0, 0.0, 0.0)
  }
}
