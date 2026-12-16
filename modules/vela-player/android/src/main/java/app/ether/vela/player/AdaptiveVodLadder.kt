package app.ether.vela.player

import androidx.media3.common.Format
import androidx.media3.exoplayer.hls.HlsManifest

/** Advisory server rung data. This class never requests another rendition's media. */
internal class AdaptiveVodLadder(
  private val policy: AdaptiveVodPolicy, private val facts: List<PlanAdaptiveRung>, private val onWarm: () -> Unit,
) {
  private val manifestBandwidth = Regex("""(?:[:,])BANDWIDTH=(\d+)""")
  private val manifestSpeed = Regex("""(?:[:,])X-ETHER-SPEED=([0-9.]+)""")
  data class WarmHint(val variant: Int, val attempt: Int)

  @Volatile var manifest: HlsManifest? = null
  @Volatile var warmHint: WarmHint? = null
    private set
  private var attempt = 0

  private fun rung(format: Format): PlanAdaptiveRung? = facts.firstOrNull {
    it.height == format.height && (it.bandwidth == format.bitrate || it.bandwidth == format.peakBitrate)
  }

  fun usesEncoder(format: Format, transcode: Boolean): Boolean = rung(format)?.let { !it.copy } ?: transcode

  fun speed(format: Format): Double? {
    val fact = rung(format)
    if (fact?.copy == true) return null
    return fact?.speed ?: manifest?.multivariantPlaylist?.tags.orEmpty().firstNotNullOfOrNull { tag ->
      if (!tag.startsWith("#EXT-X-STREAM-INF:")) return@firstNotNullOfOrNull null
      val bandwidth = manifestBandwidth.find(tag)?.groupValues?.get(1)?.toIntOrNull()
      if (bandwidth != format.bitrate && bandwidth != format.peakBitrate) return@firstNotNullOfOrNull null
      manifestSpeed.find(tag)?.groupValues?.get(1)?.toDoubleOrNull()?.takeIf { it.isFinite() && it > 0 }
    }
  }

  fun canKeepUp(format: Format): Boolean = speed(format)?.let { it >= policy.minRungSpeed } ?: true

  fun switchBufferMs(format: Format, transcode: Boolean, segmentMs: Long): Long =
    policy.rungSwitchBufferMs(usesEncoder(format, transcode), speed(format).takeIf { rung(format) != null }, segmentMs)

  fun openingBufferMs(segmentMs: Long): Long = policy.openingTranscodeBufferMs(
    segmentMs, facts.any { !it.copy && (it.speed ?: 0.0) >= policy.minRungSpeed },
  )

  @Synchronized fun warm(format: Format) {
    val fact = rung(format)?.takeIf { !it.copy && speed(format) != null } ?: return
    if (warmHint?.variant == fact.variant) return
    warmHint = WarmHint(fact.variant, ++attempt)
    onWarm()
  }

  @Synchronized fun reset() {
    warmHint = null
  }
}
