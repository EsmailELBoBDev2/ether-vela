package app.ether.vela.player

import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.MimeTypes
import androidx.media3.common.PlaybackException
import androidx.media3.exoplayer.ExoPlaybackException
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.mediacodec.MediaCodecDecoderException
import androidx.media3.exoplayer.mediacodec.MediaCodecRenderer.DecoderInitializationException

/** Returns the position for a retry only when a clear audio MediaCodec actually failed. */
internal fun AudioDecoderFallback.retryPosition(player: ExoPlayer, error: PlaybackException): Long? {
  if (error !is ExoPlaybackException || error.type != ExoPlaybackException.TYPE_RENDERER ||
    error.rendererIndex !in 0 until player.rendererCount ||
    player.getRendererType(error.rendererIndex) != C.TRACK_TYPE_AUDIO) return null
  val format = error.rendererFormat ?: return null
  val mimeType = format.sampleMimeType ?: return null
  if (format.cryptoType != C.CRYPTO_TYPE_NONE) return null

  val codec = when (error.errorCode) {
    PlaybackException.ERROR_CODE_DECODING_FAILED ->
      (error.cause as? MediaCodecDecoderException)?.codecInfo
    PlaybackException.ERROR_CODE_DECODER_INIT_FAILED ->
      (error.cause as? DecoderInitializationException)?.takeUnless { it.secureDecoderRequired }?.codecInfo
    else -> null
  } ?: return null
  // Media3's decrypt-only codec feeds the encoded sink. Passthrough bypasses the selector.
  if (codec.mimeType == MimeTypes.AUDIO_RAW || !retry(mimeType)) return null
  val position = player.currentPosition
  Log.w("vela-media3", "audio decoder ${codec.name} failed for $mimeType; retrying with FFmpeg at $position ms")
  return position
}
