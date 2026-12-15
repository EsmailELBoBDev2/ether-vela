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
  val meter: LevelMeterSettings? = null,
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
        fields.number("limiterDB") ?: return null, compressor, (fields["loudnessMeter"] as? Map<*, *>)?.let(LevelMeterSettings::from))
    }
  }
}

/** Linked compression and peak limiting preserve the relative levels of every output channel. */
internal class AudioShapingDsp(settings: ShapingSettings, sampleRate: Int, private val center: Int,
  private val meter: ProgrammeLoudness? = null,
) {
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
    val volume = meter?.gain(frame) ?: loudness
    for (channel in frame.indices) frame[channel] *= volume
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

internal data class LevelMeterSettings(
  val targetLUFS: Double, val maxGainDB: Double, val adjustmentSeconds: Double,
  val absoluteGateLUFS: Double, val relativeGateDB: Double, val offsetLUFS: Double,
  val windowSeconds: Double, val stepSeconds: Double, val surroundWeight: Double,
  val coefficients: Map<Int, List<List<Double>>>,
) {
  companion object {
    fun from(fields: Map<*, *>): LevelMeterSettings? {
      fun number(name: String) = (fields[name] as? Number)?.toDouble()?.takeIf(Double::isFinite)
      val coefficients = (fields["coefficients"] as? Map<*, *>)?.entries.orEmpty().mapNotNull { (rate, raw) ->
        val frequency = (rate as? String)?.toIntOrNull() ?: return@mapNotNull null
        val stages = (raw as? List<*>)?.mapNotNull { stage ->
          (stage as? List<*>)?.mapNotNull { (it as? Number)?.toDouble()?.takeIf(Double::isFinite) }
        } ?: return@mapNotNull null
        if (stages.size != 2 || stages.any { it.size != 5 }) null else frequency to stages
      }.toMap()
      if (coefficients.isEmpty()) return null
      return LevelMeterSettings(number("targetLUFS") ?: return null, number("maxGainDB") ?: return null,
        number("adjustmentSeconds") ?: return null, number("absoluteGateLUFS") ?: return null,
        number("relativeGateDB") ?: return null, number("offsetLUFS") ?: return null,
        number("windowSeconds") ?: return null, number("stepSeconds") ?: return null,
        number("surroundWeight") ?: return null, coefficients)
    }
  }
}

/** BS.1770 gated integrated loudness. A 0.1 LU histogram keeps the meter bounded for long plays. */
internal class ProgrammeLoudness(
  private val settings: LevelMeterSettings, sampleRate: Int, channels: Int,
) {
  private class Biquad(private val b: DoubleArray) {
    private var z1 = 0.0
    private var z2 = 0.0
    fun filter(sample: Double): Double {
      val out = sample * b[0] + z1
      z1 = sample * b[1] - out * b[3] + z2
      z2 = sample * b[2] - out * b[4]
      return out
    }
  }
  private val coeff = settings.coefficients.minBy { abs(it.key - sampleRate) }.value.map { it.toDoubleArray() }
  private val shelf = Array(channels) { Biquad(coeff[0]) }
  private val highpass = Array(channels) { Biquad(coeff[1]) }
  private val weights = DoubleArray(channels) { channel ->
    when {
      channels >= 6 && channel == 3 -> 0.0 // LFE
      channels >= 6 && channel >= 4 || channels == 5 && channel >= 3 || channels == 4 && channel >= 2 -> settings.surroundWeight
      else -> 1.0
    }
  }
  private val interval = (settings.stepSeconds * sampleRate).toInt().coerceAtLeast(1)
  private val windows = DoubleArray((settings.windowSeconds / settings.stepSeconds).toInt().coerceAtLeast(1))
  private val binEnergy = DoubleArray(1001)
  private val binCount = IntArray(1001)
  private val smoothing = (1 - exp(-1 / (sampleRate * settings.adjustmentSeconds))).toFloat()
  private var sum = 0.0
  private var count = 0
  private var cursor = 0
  private var blocks = 0
  private var allEnergy = 0.0
  private var allBlocks = 0L
  private var gain = 1f
  private var targetGain = 1f
  var integratedLUFS: Double? = null
    private set

  fun gain(frame: FloatArray): Float {
    for (channel in frame.indices) {
      if (weights[channel] == 0.0) continue
      val filtered = highpass[channel].filter(shelf[channel].filter(frame[channel].toDouble()))
      sum += weights[channel] * filtered * filtered
    }
    if (++count == interval) sampleBlock()
    gain += (targetGain - gain) * smoothing
    return gain
  }

  private fun sampleBlock() {
    windows[cursor] = sum / interval
    cursor = (cursor + 1) % windows.size
    sum = 0.0
    count = 0
    if (++blocks < windows.size) return
    val energy = windows.average()
    val lufs = lufs(energy)
    if (lufs < settings.absoluteGateLUFS || !lufs.isFinite()) return
    val index = bin(lufs)
    binEnergy[index] += energy
    binCount[index]++
    allEnergy += energy
    allBlocks++
    if (blocks % 10 != 0) return
    val threshold = bin(lufs(allEnergy / allBlocks) - settings.relativeGateDB)
    var gatedEnergy = 0.0
    var gatedCount = 0L
    for (i in threshold until binEnergy.size) {
      gatedEnergy += binEnergy[i]
      gatedCount += binCount[i]
    }
    if (gatedCount == 0L) return
    val measured = lufs(gatedEnergy / gatedCount)
    integratedLUFS = measured
    targetGain = shapingLinear((settings.targetLUFS - measured).coerceIn(0.0, settings.maxGainDB))
  }

  private fun bin(lufs: Double) = ((lufs - settings.absoluteGateLUFS) * 10).toInt().coerceIn(binEnergy.indices)
  private fun lufs(energy: Double) = settings.offsetLUFS + 10 * log10(energy)
}
