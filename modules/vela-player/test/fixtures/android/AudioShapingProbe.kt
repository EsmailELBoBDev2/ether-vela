package app.ether.vela.player

import kotlin.math.abs

private fun near(actual: Float, expected: Float, within: Float = 0.0001f) {
  check(abs(actual - expected) < within) { "expected $expected, got $actual" }
}

fun main() {
  val settings = ShapingSettings(dialogueDB = 4.0, loudnessDB = 6.0, limiterDB = -1.0, compressor = null)
  val surround = FloatArray(6) { 0.1f }
  AudioShapingDsp(settings, 48000, center = 2).process(surround)
  surround.forEachIndexed { index, sample -> near(sample, 0.1f * shapingLinear(if (index == 2) 10.0 else 6.0)) }

  val stereo = floatArrayOf(0.2f, 0f)
  AudioShapingDsp(settings.copy(loudnessDB = 0.0), 48000, center = -1).process(stereo)
  near((stereo[0] + stereo[1]) / 2, 0.1f * shapingLinear(4.0))
  near((stereo[0] - stereo[1]) / 2, 0.1f)

  val peak = floatArrayOf(0.9f, -0.45f)
  AudioShapingDsp(settings.copy(dialogueDB = 0.0), 48000, center = -1).process(peak)
  near(peak[0], shapingLinear(-1.0))
  near(peak[1], -shapingLinear(-1.0) / 2)

  val night = ShapingCompressor(-30.0, 4.0, 10.0, 5.0, 250.0, 6.0)
  check(night.reductionDB(-40.0) == 0.0)
  check(night.reductionDB(-30.0) == -0.5625)
  check(night.reductionDB(-10.0) == -15.0)
  val dsp = AudioShapingDsp(settings.copy(dialogueDB = 0.0, loudnessDB = 0.0, compressor = night), 48000, center = -1)
  val frame = FloatArray(1)
  repeat(4800) {
    frame[0] = shapingLinear(-10.0)
    dsp.process(frame)
  }
  near(frame[0], shapingLinear(-15.0))
  frame[0] = shapingLinear(-50.0)
  dsp.process(frame)
  check(frame[0] < shapingLinear(-40.0))
}
