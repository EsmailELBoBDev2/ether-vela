package androidx.media3.common.audio

import java.nio.ByteBuffer
import java.nio.ByteOrder

interface AudioProcessor {
  data class AudioFormat(val sampleRate: Int, val channelCount: Int, val encoding: Int) {
    companion object { val NOT_SET = AudioFormat(-1, -1, -1) }
  }
  class StreamMetadata
  companion object { val EMPTY_BUFFER: ByteBuffer = ByteBuffer.allocateDirect(0).order(ByteOrder.nativeOrder()) }
}

abstract class BaseAudioProcessor {
  protected var inputAudioFormat = AudioProcessor.AudioFormat.NOT_SET
  private var buffer = AudioProcessor.EMPTY_BUFFER
  private var output = AudioProcessor.EMPTY_BUFFER

  fun configureAndFlush(format: AudioProcessor.AudioFormat) {
    inputAudioFormat = format
    check(onConfigure(format) == format)
    output = AudioProcessor.EMPTY_BUFFER
    onFlush(AudioProcessor.StreamMetadata())
  }

  // Media3 starts with the same empty singleton it queues while polling its pipeline.
  protected fun replaceOutputBuffer(size: Int): ByteBuffer {
    if (buffer.capacity() < size) buffer = ByteBuffer.allocateDirect(size).order(ByteOrder.nativeOrder())
    else buffer.clear()
    output = buffer
    return buffer
  }

  fun getOutput(): ByteBuffer = output.also { output = AudioProcessor.EMPTY_BUFFER }
  protected abstract fun onConfigure(inputAudioFormat: AudioProcessor.AudioFormat): AudioProcessor.AudioFormat
  protected abstract fun onFlush(streamMetadata: AudioProcessor.StreamMetadata)
  abstract fun queueInput(inputBuffer: ByteBuffer)
}
