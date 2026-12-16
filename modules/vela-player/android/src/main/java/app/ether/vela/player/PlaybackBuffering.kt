package app.ether.vela.player

internal data class PlaybackBuffering(
  val minimumMs: Int, val maximumMs: Int, val startMs: Int, val resumeMs: Int, val prioritizeTime: Boolean,
)

/** Live Wi-Fi needs enough media to bridge packet jitter before starting/resuming.
 * Trailer and VOD start latency stays unchanged. Only one live decoder is retained. */
internal fun playbackBuffering(preview: Boolean, live: Boolean, lowLatency: Boolean = false): PlaybackBuffering {
  if (live && lowLatency) return PlaybackBuffering(minimumMs = 1000, maximumMs = 5000,
    startMs = 300, resumeMs = 600, prioritizeTime = true)
  return PlaybackBuffering(
    minimumMs = if (preview) { if (live) 8000 else 2000 } else 15000,
    maximumMs = if (preview) { if (live) 20000 else 5000 } else 50000,
    startMs = if (live) 3000 else 500,
    resumeMs = if (live) 5000 else 1000,
    prioritizeTime = live,
  )
}

internal fun playbackBufferBytes(preview: Boolean, shared: Boolean, memoryClassMb: Int?): Int {
  val mib = when {
    preview -> 8
    shared -> 16
    memoryClassMb != null -> (memoryClassMb / 4).coerceIn(16, 64)
    else -> 64
  }
  return mib * 1024 * 1024
}

internal data class VideoRung(val height: Int, val bitrate: Int)
internal data class AdaptiveContinuation(val rung: VideoRung?, val resumeLevel: Int)

internal fun resumeVideoRung(previous: VideoRung, available: List<VideoRung>): VideoRung? =
  available.filter { it.height in 1..previous.height && it.bitrate > 0 }
    .maxWithOrNull(compareBy<VideoRung> { it.height }.thenBy { -kotlin.math.abs(it.bitrate.toLong() - previous.bitrate) })
