package androidx.media3.exoplayer.audio

import java.nio.ByteBuffer

interface AudioOutput {
  fun write(buffer: ByteBuffer, encodedAccessUnitCount: Int, presentationTimeUs: Long): Boolean
  fun flush()
}

open class ForwardingAudioOutput(output: AudioOutput) : AudioOutput by output

interface AudioOutputProvider {
  class OutputConfig(val channelMask: Int, val sampleRate: Int)
}
