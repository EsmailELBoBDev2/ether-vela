package app.ether.vela.player

/** Same media read policy as web/engine/read-retry.ts and iOS ScopedMediaHTTP. */
internal fun transientMediaHttpStatus(code: Int) = code in 500..599 || code == 408 || code == 429
internal fun transientMediaFailure(code: Int) = transientMediaHttpStatus(code) || code in 2000..2002

internal fun mediaRetryWait(attempt: Int, elapsedMs: Long, retryAfterMs: Long?, live: Boolean): Long? {
  val delay = if (live) {
    if (attempt == 0) 1000L else 2000L
  } else longArrayOf(1000, 2000, 4000, 8000, 15000, 15000, 15000).getOrNull(attempt) ?: return null
  val wait = maxOf(delay, retryAfterMs ?: 0)
  return wait.takeIf { it <= 60000 - elapsedMs }
}

internal fun mediaRetryAfter(value: String?, nowMs: Long = System.currentTimeMillis()): Long? {
  val raw = value?.trim()?.takeIf { it.isNotEmpty() } ?: return null
  if (raw.all { it in '0'..'9' }) return (raw.toLongOrNull() ?: Long.MAX_VALUE).coerceAtMost(Long.MAX_VALUE / 1000) * 1000
  val date = java.text.SimpleDateFormat("EEE, dd MMM yyyy HH:mm:ss z", java.util.Locale.US).apply { isLenient = false }
  return runCatching { (date.parse(raw)!!.time - nowMs).coerceAtLeast(0) }.getOrNull()
}

internal fun mediaFailureMessage(code: Int) = if (transientMediaFailure(code)) {
  "The stream is temporarily unavailable. Please try again."
} else {
  "This media could not be played. Please try again."
}

internal fun originalLostResponse(status: Int, marker: String?) =
  status == 409 && marker == "original_lost"

internal fun originalEndedEarly(positionSeconds: Double, durationSeconds: Double?) =
  durationSeconds != null && durationSeconds.isFinite() && durationSeconds > 2 && positionSeconds < durationSeconds - 2


/** Extractors can omit an unsupported video stream while retaining perfectly playable audio. */
/**
 * A file on the device (a download) has no server to fall back to, so video a decoder reports as beyond
 * its rated capabilities still counts: Media3 plays it, usually fine (1080p60 AVC on a MediaTek phone).
 * A stream refuses it instead, so the server can transcode.
 */
internal fun localMedia(scheme: String?) = scheme == "file" || scheme == "content"

internal fun missingSupportedVideo(hasTracks: Boolean, hasVideo: Boolean, supportedVideo: Boolean, expectsVideo: Boolean) =
  hasTracks && ((hasVideo && !supportedVideo) || (!hasVideo && expectsVideo))


/** External sidecars belong to the client even over a server-generated HLS/DASH path. */
internal fun localSubtitleSelection(original: Boolean, selected: PlanTrack?, clientOnly: Boolean) =
  original || clientOnly || selected?.canRenderExternal == true
