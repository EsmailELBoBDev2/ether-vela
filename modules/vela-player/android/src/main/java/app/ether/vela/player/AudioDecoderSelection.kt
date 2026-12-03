package app.ether.vela.player

import androidx.media3.common.MimeTypes

// Some platform FLAC decoders allocate fixed input buffers smaller than valid FLAC frames.
// FFmpeg grows its input buffers, so let its renderer handle FLAC when it is available.
internal fun usesFfmpegFlac(mimeType: String, secure: Boolean, supportsFormat: (String) -> Boolean): Boolean =
  mimeType == MimeTypes.AUDIO_FLAC && !secure && supportsFormat(mimeType)
