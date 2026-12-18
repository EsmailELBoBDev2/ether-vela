package app.ether.vela.player

import kotlin.math.abs

/** Media3 exposes the requested position before its playback thread has finished the seek. */
internal class SubtitleSeek(val targetMs: Long?, private val preferSync: Boolean = false) {
  fun landed(positionMs: Long, ready: Boolean): Boolean {
    val toleranceMs = if (preferSync) 1500L else 1000L
    return ready && (targetMs == null || abs(positionMs - targetMs) < toleranceMs)
  }
}

internal fun subtitleMicros(positionMs: Long, offsetUs: Long) = positionMs * 1000 - offsetUs

/** Ether windows and timestamps are on the title clock. The renderer uses the media clock. */
internal class SubtitleWindowClock(private val originUs: Long) {
  fun titleMillis(mediaUs: Long): Long = ((mediaUs + originUs) / 1000).coerceAtLeast(0)
  fun mediaMicros(titleUs: Long): Long = titleUs - originUs
  fun fromMillis(mediaUs: Long, previous: Long?): Long {
    val current = titleMillis(mediaUs)
    // Move the base before the end of the two-minute window, giving the next request time to land.
    return if (previous == null || current < previous || current - previous >= 100_000) current else previous
  }
}
