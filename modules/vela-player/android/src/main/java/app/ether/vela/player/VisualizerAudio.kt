package app.ether.vela.player

import java.nio.ByteBuffer
import java.util.concurrent.locks.ReentrantLock
import kotlin.math.roundToLong

/** One music deck's post-EQ, post-fade PCM in the sink's (continuous across items) clock.
 * The playback thread never waits for the visualizer. A skipped buffer contributes silence. */
internal class VisualizerAudio {
  companion object {
    const val SILENT_RATE = 48_000
    const val WINDOW = 4096
  }
  private val lock = ReentrantLock()
  private val mono = FloatArray(1 shl 18)
  private var first = 0L
  private var end = 0L
  @Volatile private var generation = 0
  private var writtenGeneration = 0
  @Volatile private var writtenRate = 0
  val sampleRate: Int get() = writtenRate

  private var skipped = false // playback thread only

  /** Sink seeks/resets invalidate the previous route immediately, including before the next write. */
  fun invalidate() { generation++ }

  fun write(output: ByteBuffer, frames: Int, channels: Int, rate: Int, float: Boolean, itemFrame: Double, offsetUs: Long) {
    if (!lock.tryLock()) {
      skipped = true
      return
    }
    try {
      val start = (itemFrame + offsetUs * (rate / 1e6)).roundToLong()
      val stop = start + frames
      if (writtenGeneration != generation || writtenRate != rate) {
        writtenGeneration = generation
        first = start
        end = start
      }
      if (start != end) {
        if (skipped && start > end && start - end < mono.size) {
          for (frame in end until start) mono[frame.toInt() and (mono.size - 1)] = 0f
        } else first = start
      }
      skipped = false
      val bytes = if (float) 4 else 2
      for (frame in start until stop) {
        val source = (frame - start).toInt() * channels * bytes
        var sum = 0f
        for (ch in 0 until channels) {
          val at = source + ch * bytes
          sum += if (float) output.getFloat(at) else output.getShort(at) / 32768f
        }
        mono[frame.toInt() and (mono.size - 1)] = sum / channels
      }
      first = maxOf(first, stop - mono.size)
      end = stop
      writtenRate = rate
    } finally { lock.unlock() }
  }

  fun add(heardUs: Long, dest: FloatArray, outputRate: Int) {
    lock.lock() // Only the renderer waits for an in-progress write.
    try {
      val rate = writtenRate
      if (writtenGeneration != generation || rate == 0) return
      val heard = (heardUs * (rate / 1e6)).roundToLong()
      if (rate == outputRate) {
        val pos = heard - dest.size
        for (i in maxOf(first - pos, 0L) until minOf(end - pos, dest.size.toLong())) {
          dest[i.toInt()] += mono[(pos + i).toInt() and (mono.size - 1)]
        }
      } else {
        // Crossfading decks can differ. Align both windows at the heard position.
        for (i in dest.indices) {
          val behind = (dest.size - i) * rate.toLong()
          val frame = heard - (behind + outputRate - 1) / outputRate
          if (frame >= first && frame < end) dest[i] += mono[frame.toInt() and (mono.size - 1)]
        }
      }
    } finally { lock.unlock() }
  }
}
