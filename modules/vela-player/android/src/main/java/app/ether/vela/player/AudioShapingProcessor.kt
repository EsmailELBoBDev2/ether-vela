package app.ether.vela.player

import android.media.AudioFormat
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.audio.AudioProcessor
import androidx.media3.common.audio.BaseAudioProcessor
import androidx.media3.exoplayer.audio.AudioOutput
import androidx.media3.exoplayer.audio.AudioOutputProvider
import androidx.media3.exoplayer.audio.ForwardingAudioOutput
import java.nio.ByteBuffer
import java.nio.ByteOrder
import kotlin.math.abs
import kotlin.math.log10
import kotlin.math.roundToInt

internal class ShapingControl(initial: ShapingSettings?) {
  @Volatile var requested = initial
  @Volatile var applied: ShapingSettings? = null
}

/** Both Media3's int16 chain and its float output share the same processing. Float output bypasses
 * DefaultAudioSink's custom processor chain, so its output processes each buffer before AudioTrack. */
internal class AudioShapingProcessor(private val control: ShapingControl) : BaseAudioProcessor() {
  private var stage: ShapingStage? = null

  override fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat =
    if (inputAudioFormat.encoding == C.ENCODING_PCM_16BIT) inputAudioFormat else AudioProcessor.AudioFormat.NOT_SET

  override fun onFlush(streamMetadata: AudioProcessor.StreamMetadata) {
    val channels = inputAudioFormat.channelCount
    stage = if (channels > 0) ShapingStage(control, channels, inputAudioFormat.sampleRate,
      if (channels == 3 || channels >= 5) 2 else -1) else null
  }

  override fun queueInput(inputBuffer: ByteBuffer) {
    // Media3 polls the chain with EMPTY_BUFFER, which BaseAudioProcessor also
    // uses as its backing output until it receives its first nonempty input.
    if (!inputBuffer.hasRemaining()) return
    val output = replaceOutputBuffer(inputBuffer.remaining())
    val current = stage
    if (current == null || !current.process(inputBuffer, output, floating = false)) output.put(inputBuffer)
    output.flip()
  }
}

internal class ShapedFloatOutput(
  output: AudioOutput, private val control: ShapingControl, config: AudioOutputProvider.OutputConfig,
) : ForwardingAudioOutput(output) {
  private val mask = config.channelMask
  private val channels = Integer.bitCount(mask)
  private val rate = config.sampleRate
  private val frontCenter = AudioFormat.CHANNEL_OUT_FRONT_CENTER
  private val center = if (mask and frontCenter != 0) Integer.bitCount(mask and (frontCenter - 1)) else -1
  private var stage = ShapingStage(control, channels, rate, center)
  private var source: ByteBuffer? = null
  private var bypassing = false
  private var processed = ByteBuffer.allocateDirect(0).order(ByteOrder.nativeOrder())

  override fun write(buffer: ByteBuffer, encodedAccessUnitCount: Int, presentationTimeUs: Long): Boolean {
    if (source == null && control.requested == null || source === buffer && bypassing) {
      control.applied = null
      val done = super.write(buffer, encodedAccessUnitCount, presentationTimeUs)
      source = if (done) null else buffer
      bypassing = !done
      return done
    }
    if (source !== buffer) {
      if (processed.capacity() < buffer.remaining()) {
        processed = ByteBuffer.allocateDirect(buffer.remaining()).order(ByteOrder.nativeOrder())
      }
      processed.clear()
      val input = buffer.duplicate().order(ByteOrder.nativeOrder())
      if (!stage.process(input, processed, floating = true)) processed.put(input)
      processed.flip()
      source = buffer
    }
    val before = processed.position()
    val done = super.write(processed, encodedAccessUnitCount, presentationTimeUs)
    buffer.position(buffer.position() + processed.position() - before)
    if (done) source = null
    return done
  }

  override fun flush() {
    source = null
    bypassing = false
    stage = ShapingStage(control, channels, rate, center)
    super.flush()
  }
}

private class ShapingStage(
  private val control: ShapingControl, channels: Int, private val rate: Int, private val center: Int,
) {
  private val frame = FloatArray(channels)
  private var prior: ShapingSettings? = null
  private var dsp: AudioShapingDsp? = null
  private var meter: ProgrammeLoudness? = null
  private var frames = 0
  private var inputPeak = 0f
  private var outputPeak = 0f
  private var inputDialogue = 0f
  private var outputDialogue = 0f

  fun process(input: ByteBuffer, output: ByteBuffer, floating: Boolean): Boolean {
    val requested = control.requested
    if (requested != prior) {
      if (prior?.meter != requested?.meter) {
        meter = requested?.meter?.let { ProgrammeLoudness(it, rate, frame.size) }
      }
      prior = requested
      dsp = requested?.let { AudioShapingDsp(it, rate, center, meter) }
      frames = 0
      inputPeak = 0f
      outputPeak = 0f
      inputDialogue = 0f
      outputDialogue = 0f
    }
    control.applied = requested
    val current = dsp ?: return false
    val sampleSize = if (floating) 4 else 2
    if (frame.isEmpty()) return false
    while (input.remaining() >= frame.size * sampleSize) {
      for (channel in frame.indices) {
        val sample = if (floating) input.float else input.short / 32768f
        frame[channel] = sample
        inputPeak = maxOf(inputPeak, abs(sample))
      }
      inputDialogue = maxOf(inputDialogue, dialogue())
      current.process(frame)
      outputDialogue = maxOf(outputDialogue, dialogue())
      for (sample in frame) {
        outputPeak = maxOf(outputPeak, abs(sample))
        if (floating) output.putFloat(sample) else output.putShort((sample * 32768f).roundToInt().toShort())
      }
      frames++
    }
    if (input.hasRemaining()) output.put(input)
    if (frames >= rate * 5) {
      Log.d("vela-media3", "audio shaping ${frame.size}ch peak dBFS ${db(inputPeak)} -> ${db(outputPeak)}; dialogue ${db(inputDialogue)} -> ${db(outputDialogue)}")
      frames = 0
      inputPeak = 0f
      outputPeak = 0f
      inputDialogue = 0f
      outputDialogue = 0f
    }
    return true
  }

  private fun dialogue() = when {
    frame.size == 2 -> abs((frame[0] + frame[1]) * 0.5f)
    center in frame.indices -> abs(frame[center])
    else -> 0f
  }

  private fun db(peak: Float) = (200 * log10(peak.coerceAtLeast(0.000001f))).roundToInt() / 10f
}
