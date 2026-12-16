package app.ether.vela.player

import android.os.SystemClock
import android.util.Log
import androidx.media3.common.Format
import androidx.media3.exoplayer.hls.HlsManifest

/** Advisory server rung data. This class never requests another rendition's media. */
internal class AdaptiveVodLadder(
  private val policy: AdaptiveVodPolicy, private val facts: List<PlanAdaptiveRung>, private val onWarm: () -> Unit,
) {
  private val manifestBandwidth = Regex("""(?:[:,])BANDWIDTH=(\d+)""")
  private val manifestSpeed = Regex("""(?:[:,])X-ETHER-SPEED=([0-9.]+)""")
  private val initSegment = Regex("""init(?:-\d+)?\.mp4""")
  private val warmGate = AdaptiveWarmGate(policy)

  @Volatile private var manifestSpeeds = emptyMap<Int, Double>()
  @Volatile private var initDirectories = emptyMap<Int, String>()
  private var pendingInit: Pair<Int, String>? = null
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
    initDirectories = buildMap {
      for (variant in manifest?.multivariantPlaylist?.variants.orEmpty()) {
        val path = variant.url.path ?: continue
        val fact = rung(variant.format) ?: continue
        putIfAbsent(fact.variant, path.substringBeforeLast('/'))
      }
    }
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

  fun switchBufferMs(format: Format, transcode: Boolean, segmentMs: Long, now: Long): Long =
    if (usesEncoder(format, transcode)) warmGate.switchBufferMs(warmVariant(format), speed(format), segmentMs, format.height, now)
    else 0L

  val hasWarmRung: Boolean get() = facts.any {
    !it.copy && (it.speed ?: manifestSpeeds[it.bandwidth] ?: 0.0) >= policy.minRungSpeed
  }

  @Synchronized fun warm(format: Format, now: Long) {
    val variant = warmVariant(format) ?: return
    warmHint = warmGate.hint(variant, speed(format), now) ?: return
    onWarm()
  }

  fun waitsForInit(format: Format, now: Long, bufferMs: Double, reserveMs: Long): Boolean =
    warmGate.waitForInitMs(warmVariant(format), now, bufferMs, reserveMs) > 0

  @Synchronized fun selected(format: Format) {
    val variant = warmVariant(format) ?: return
    val directory = initDirectories[variant] ?: return
    pendingInit = variant to directory
  }

  @Synchronized fun initRequested(path: String?) {
    val (variant, directory) = pendingInit ?: return
    if (path == null || path.substringBeforeLast('/') != directory ||
      !initSegment.matches(path.substringAfterLast('/'))) return
    pendingInit = null
    warmGate.hintAgeMs(variant, SystemClock.elapsedRealtime())?.let {
      Log.i("vela-media3", "adaptive vod warm to init variant=$variant hintToInitMs=$it")
    }
  }

  private fun warmVariant(format: Format): Int? =
    rung(format)?.takeIf { !it.copy && speed(format) != null }?.variant

  fun resolveWarm(variant: Int, attempt: Int, admitted: Boolean) = warmGate.resolve(variant, attempt, admitted)

  @Synchronized fun reset() {
    warmHint = null
    pendingInit = null
    warmGate.reset()
  }
}
