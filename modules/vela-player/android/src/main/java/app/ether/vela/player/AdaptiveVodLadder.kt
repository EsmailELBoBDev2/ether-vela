package app.ether.vela.player

import androidx.media3.common.Format
import androidx.media3.exoplayer.hls.HlsManifest

/** Advisory server rung data. This class never requests another rendition's media. */
internal class AdaptiveVodLadder(
  private val policy: AdaptiveVodPolicy, private val facts: List<PlanAdaptiveRung>, private val onWarm: () -> Unit,
) {
  private val manifestBandwidth = Regex("""(?:[:,])BANDWIDTH=(\d+)""")
  private val manifestSpeed = Regex("""(?:[:,])X-ETHER-SPEED=([0-9.]+)""")
  private val warmGate = AdaptiveWarmGate(policy)

  @Volatile private var manifestSpeeds = emptyMap<Int, Double>()
  @Volatile var warmHint: AdaptiveWarmGate.Hint? = null
    private set

  private fun rung(format: Format): PlanAdaptiveRung? = facts.firstOrNull {
    it.height == format.height && (it.bandwidth == format.bitrate || it.bandwidth == format.peakBitrate)
  }

  fun usesEncoder(format: Format, transcode: Boolean): Boolean = rung(format)?.let { !it.copy } ?: transcode

  fun speed(format: Format): Double? {
    val fact = rung(format)
    if (fact?.copy == true) return null
    val speeds = manifestSpeeds
    return fact?.speed ?: speeds[format.peakBitrate] ?: speeds[format.bitrate]
  }

  fun setManifest(manifest: HlsManifest?) {
    manifestSpeeds = buildMap {
      for (tag in manifest?.multivariantPlaylist?.tags.orEmpty()) {
        if (!tag.startsWith("#EXT-X-STREAM-INF:")) continue
        val bandwidth = manifestBandwidth.find(tag)?.groupValues?.get(1)?.toIntOrNull() ?: continue
        val speed = manifestSpeed.find(tag)?.groupValues?.get(1)?.toDoubleOrNull()
        if (speed != null && speed.isFinite() && speed > 0) putIfAbsent(bandwidth, speed)
      }
    }
  }

  fun canKeepUp(format: Format): Boolean = speed(format)?.let { it >= policy.minRungSpeed } ?: true

  fun switchBufferMs(format: Format, transcode: Boolean, segmentMs: Long): Long =
    policy.rungSwitchBufferMs(usesEncoder(format, transcode), speed(format).takeIf { rung(format) != null }, segmentMs, format.height)

  val hasWarmRung: Boolean get() = facts.any {
    !it.copy && (it.speed ?: manifestSpeeds[it.bandwidth] ?: 0.0) >= policy.minRungSpeed
  }

  @Synchronized fun warm(format: Format, now: Long) {
    val variant = warmVariant(format) ?: return
    warmHint = warmGate.hint(variant, speed(format), now) ?: return
    onWarm()
  }

  private fun warmVariant(format: Format): Int? =
    rung(format)?.takeIf { !it.copy && speed(format) != null }?.variant

  fun upgradeAdmitted(format: Format, now: Long): Boolean =
    warmVariant(format)?.let { warmGate.ready(it, now) } ?: true

  fun resolveWarm(variant: Int, attempt: Int, admitted: Boolean) = warmGate.resolve(variant, attempt, admitted)

  @Synchronized fun reset() {
    warmHint = null
    warmGate.reset()
  }
}
