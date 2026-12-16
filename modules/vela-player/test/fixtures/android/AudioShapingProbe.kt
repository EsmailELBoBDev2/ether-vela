package app.ether.vela.player

import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.PI
import kotlin.math.sin

private fun near(actual: Float, expected: Float, within: Float = 0.0001f) {
  check(abs(actual - expected) < within) { "expected $expected, got $actual" }
}

fun main() {
  val settings = ShapingSettings(dialogueDB = 4.0, loudnessDB = 6.0, limiterDB = -1.0, compressor = null)
  val format = AudioProcessor.AudioFormat(48000, 2, C.ENCODING_PCM_16BIT)
  for (requested in listOf(null, settings)) {
    val processor = AudioShapingProcessor(ShapingControl(requested))
    processor.configureAndFlush(format)
    processor.queueInput(AudioProcessor.EMPTY_BUFFER)
    check(!processor.getOutput().hasRemaining())
    val frame = ByteBuffer.allocateDirect(4).order(ByteOrder.nativeOrder())
    frame.putShort(1000).putShort(1000).flip()
    processor.queueInput(frame)
    check(!frame.hasRemaining())
    processor.queueInput(AudioProcessor.EMPTY_BUFFER)
    val output = processor.getOutput()
    val expected = if (requested == null) 1000 else 3162
    check(output.short.toInt() == expected && output.short.toInt() == expected)
  }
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

  val level = LevelMeterSettings(-24.0, 18.0, 3.0, -70.0, 10.0, -0.691, 0.4, 0.1, 1.41,
    mapOf(48000 to listOf(listOf(1.53512486, -2.69169619, 1.19839281, -1.69065929, 0.73248077),
      listOf(1.0, -2.0, 1.0, -1.99004745, 0.99007225))))
  val meter = ProgrammeLoudness(level, 48000, 1)
  repeat(48000) { near(meter.gain(frame.also { it[0] = 0f }), 1f) }
  check(meter.integratedLUFS == null)
  var lift = 1f
  repeat(48000 * 20) { index ->
    frame[0] = (0.014125 * sin(2 * PI * 1000 * index / 48000)).toFloat()
    lift = meter.gain(frame)
  }
  check(meter.integratedLUFS!! in -40.5..-39.5)
  check(lift in shapingLinear(15.0)..shapingLinear(17.0))

  val loud = ProgrammeLoudness(level, 48000, 1)
  repeat(48000 * 3) { index ->
    frame[0] = (0.4 * sin(2 * PI * 1000 * index / 48000)).toFloat()
    near(loud.gain(frame), 1f)
  }
}
