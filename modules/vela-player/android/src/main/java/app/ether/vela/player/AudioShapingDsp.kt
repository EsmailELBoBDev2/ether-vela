package app.ether.vela.player

import kotlin.math.abs
import kotlin.math.exp
import kotlin.math.log10
import kotlin.math.pow

internal fun shapingLinear(db: Double): Float = 10.0.pow(db / 20).toFloat()

internal data class ShapingCompressor(
  val thresholdDB: Double, val ratio: Double, val makeupDB: Double,
  val attackMs: Double, val releaseMs: Double, val kneeDB: Double,
) {
  fun reductionDB(inputDB: Double): Double {
    val over = inputDB - thresholdDB
    val half = kneeDB / 2
    val slope = 1 / ratio - 1
    if (over <= -half) return 0.0
    if (over >= half) return slope * over
    return slope * (over + half).pow(2) / (2 * kneeDB)
  }
}

internal data class ShapingSettings(
  val dialogueDB: Double, val loudnessDB: Double, val limiterDB: Double, val compressor: ShapingCompressor?,
) {
  companion object {
    fun from(fields: Map<String, Any?>?): ShapingSettings? {
      if (fields == null) return null
      fun Map<*, *>.number(name: String) = (get(name) as? Number)?.toDouble()?.takeIf(Double::isFinite)
      val compressor = (fields["compressor"] as? Map<*, *>)?.let {
        ShapingCompressor(
          it.number("thresholdDB") ?: return@let null, it.number("ratio") ?: return@let null,
          it.number("makeupGainDB") ?: return@let null, it.number("attackMilliseconds") ?: return@let null,
          it.number("releaseMilliseconds") ?: return@let null, it.number("kneeDB") ?: return@let null,
        )
      }
      return ShapingSettings(fields.number("dialogueGainDB") ?: 0.0, fields.number("loudnessGainDB") ?: 0.0,
        fields.number("limiterDB") ?: return null, compressor)
    }
  }
}

/** Linked compression and peak limiting preserve the relative levels of every output channel. */
internal class AudioShapingDsp(settings: ShapingSettings, sampleRate: Int, private val center: Int) {
  private val loudness = shapingLinear(settings.loudnessDB)
  private val dialogue = shapingLinear(settings.dialogueDB)
  private val ceiling = shapingLinear(settings.limiterDB)
  private val compressor = settings.compressor
  private val makeup = compressor?.let { shapingLinear(it.makeupDB) } ?: 1f
  private val attack = compressor?.let { smoothing(it.attackMs, sampleRate) } ?: 0f
  private val release = compressor?.let { smoothing(it.releaseMs, sampleRate) } ?: 0f
  // The inner loop interpolates a table instead of taking a logarithm for every PCM frame.
  private val curve = compressor?.let { FloatArray(8193) { index -> compressionGain(index / 4096f, it) } }
  private var gain = 1f

  fun process(frame: FloatArray) {
    for (channel in frame.indices) frame[channel] *= loudness
    if (dialogue != 1f) {
      if (frame.size == 2) {
        val lift = (frame[0] + frame[1]) * 0.5f * (dialogue - 1f)
        frame[0] += lift
        frame[1] += lift
      } else if (center in frame.indices) {
        frame[center] *= dialogue
      }
    }
    var peak = 0f
    for (sample in frame) peak = maxOf(peak, abs(sample))
    if (curve != null && compressor != null) {
      val index = peak * 4096f
      val bin = index.toInt()
      val target = if (bin < curve.lastIndex) curve[bin] + (curve[bin + 1] - curve[bin]) * (index - bin)
        else compressionGain(peak, compressor)
      val coefficient = if (target < gain) attack else release
      gain = target + coefficient * (gain - target)
    }
    val withMakeup = gain * makeup
    val bounded = if (peak * withMakeup > ceiling) ceiling / peak else withMakeup
    for (channel in frame.indices) frame[channel] *= bounded
  }

  private fun smoothing(milliseconds: Double, rate: Int) = exp(-1000 / (milliseconds * rate)).toFloat()
  private fun compressionGain(peak: Float, compressor: ShapingCompressor) =
    if (peak <= 0f) 1f else shapingLinear(compressor.reductionDB(20 * log10(peak.toDouble())))
}
