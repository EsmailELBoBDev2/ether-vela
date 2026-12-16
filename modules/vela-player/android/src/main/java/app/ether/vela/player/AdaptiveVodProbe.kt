package app.ether.vela.player

import android.net.Uri
import android.os.SystemClock
import android.util.Log
import androidx.media3.common.Format
import androidx.media3.common.util.UriUtil
import androidx.media3.datasource.DataSourceInputStream
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.hls.HlsManifest
import androidx.media3.exoplayer.hls.playlist.HlsMediaPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsMultivariantPlaylist
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistParser

/** One speculative media request per item. It uses the playback grant and leaves Media3's queue alone. */
internal class AdaptiveVodProbe(private val policy: AdaptiveVodPolicy, private val grant: MediaAccess?) {
  @Volatile var manifest: HlsManifest? = null
  private data class Attempt(val finishedMs: Long, val durationMs: Double, val elapsedMs: Long, val retryMs: Long)
  private val attempts = mutableMapOf<Int, Attempt>()
  private var generation = 0L
  private var running: Thread? = null
  private var disposed = false

  @Synchronized fun permits(bitrate: Int, now: Long, bufferMs: Double): Boolean {
    val result = attempts[bitrate] ?: return false
    return now - result.finishedMs <= policy.probeValidMs &&
      policy.probeCanSwitch(result.durationMs, result.elapsedMs, bufferMs)
  }

  @Synchronized fun request(candidates: List<Format>, nextUs: Long, now: Long, bufferMs: Double) {
    val master = manifest?.multivariantPlaylist ?: return
    if (disposed || running != null || policy.probeRetryMs <= 0 || bufferMs < policy.probeMarginMs || nextUs < 0) return
    if (candidates.any { permits(it.bitrate, now, bufferMs) }) return
    val target = candidates.firstOrNull { format ->
      val previous = attempts[format.bitrate]
      previous == null || (now - previous.finishedMs >= previous.retryMs && !permits(format.bitrate, now, bufferMs))
    } ?: return
    val uri = master.variants.firstOrNull {
      it.format.bitrate == target.bitrate && it.format.width == target.width && it.format.height == target.height
    }?.url ?: return
    val previous = attempts[target.bitrate]
    val startedIn = generation
    running = Thread({
      val start = SystemClock.elapsedRealtime()
      var durationMs = 0.0
      try {
        durationMs = readSegment(master, uri, nextUs)
      } catch (_: Exception) {
        // A failed speculative read never becomes a playback failure.
      } finally {
        val finish = SystemClock.elapsedRealtime()
        synchronized(this) {
          running = null
          if (!disposed && startedIn == generation) {
            val elapsed = (finish - start).coerceAtLeast(1)
            val passed = policy.probeCanSwitch(durationMs, elapsed, Double.POSITIVE_INFINITY)
            val retry = if (passed) policy.probeValidMs else
              ((previous?.retryMs ?: 0L) * 2).coerceIn(policy.probeRetryMs, policy.probeMaxRetryMs)
            attempts[target.bitrate] = Attempt(finish, durationMs, elapsed, retry)
            Log.d("vela-media3", "adaptive vod probe height=${target.height} bitrate=${target.bitrate} " +
              "segmentMs=$durationMs elapsedMs=$elapsed passed=$passed")
          }
        }
      }
    }, "Vela adaptive VOD probe").also { it.start() }
  }

  private fun readSegment(master: HlsMultivariantPlaylist, uri: Uri, nextUs: Long): Double {
    val source = ScopedMediaDataSource(grant, timeoutMs = 4_000)
    val playlist = DataSourceInputStream(source, DataSpec(uri)).use {
      it.open()
      HlsPlaylistParser(master, null).parse(source.getUri() ?: uri, it) as? HlsMediaPlaylist
    } ?: return 0.0
    if (Thread.currentThread().isInterrupted) return 0.0
    val segment = playlist.segments.firstOrNull { it.relativeStartTimeUs >= nextUs - 1_000 } ?: return 0.0
    if (segment.hasGapTag || segment.durationUs <= 0) return 0.0
    val segmentUri = UriUtil.resolveToUri(playlist.baseUri, segment.url)
    val spec = DataSpec.Builder().setUri(segmentUri).setPosition(segment.byteRangeOffset).setLength(segment.byteRangeLength).build()
    val buffer = ByteArray(32_768)
    var total = 0L
    val deadline = SystemClock.elapsedRealtime() + 8_000
    DataSourceInputStream(source, spec).use { stream ->
      while (!Thread.currentThread().isInterrupted && SystemClock.elapsedRealtime() < deadline && total < 32L * 1024 * 1024) {
        val count = stream.read(buffer)
        if (count < 0) return if (total > 0) segment.durationUs / 1000.0 else 0.0
        total += count
      }
    }
    return 0.0
  }

  @Synchronized fun reset() {
    generation++
    attempts.clear()
    running?.interrupt()
  }

  @Synchronized fun dispose() {
    disposed = true
    reset()
  }
}
