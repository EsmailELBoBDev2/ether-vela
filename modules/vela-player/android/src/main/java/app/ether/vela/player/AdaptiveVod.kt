package app.ether.vela.player

import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Timeline
import androidx.media3.common.TrackGroup
import androidx.media3.common.util.Clock
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
import androidx.media3.exoplayer.hls.playlist.HlsPlaylistTracker
import androidx.media3.exoplayer.hls.playlist.HlsRedundantGroup
import androidx.media3.exoplayer.source.chunk.Chunk
import androidx.media3.exoplayer.source.chunk.MediaChunk
import androidx.media3.exoplayer.source.chunk.MediaChunkIterator
import androidx.media3.exoplayer.trackselection.AdaptiveTrackSelection
import androidx.media3.exoplayer.upstream.BandwidthMeter
import androidx.media3.exoplayer.upstream.DefaultAllocator
import com.google.common.collect.ImmutableList

/** Bridges Media3's synchronous selection/load-control callbacks with the media load and clock facts. */
internal class AdaptiveVod {
  @Volatile var item: Item? = null

  class Item(val id: String, val policy: AdaptiveVodPolicy) {
    val abandon = AdaptiveVodAbandon(policy)
    var playlistTracker: HlsPlaylistTracker? = null

    // The primary manifest can stay on the first VOD playlist even after a step-up.
    fun targetDurationUs(renditionId: String?): Long {
      val tracker = playlistTracker ?: return 0
      val rendition = tracker.getRedundantGroups(HlsRedundantGroup.VARIANT)
        ?.firstOrNull { it.groupKey.format.id == renditionId } ?: return 0
      return tracker.getPlaylistSnapshot(rendition.currentPlaylistUrl, false)?.targetDurationUs ?: 0
    }

    private data class Transfer(val durationMs: Long, val rateBps: Double)
    private val transfers = ArrayDeque<Transfer>()
    private var downloadMs = 0L
    @Volatile var upgradeBudgetBps = 0.0
      private set
    @Volatile var resumeLevel = 0
      private set
    @Volatile var lastRebufferMs = C.TIME_UNSET
      private set
    private var smoothFromMs: Long? = null

    @Synchronized fun loaded(durationMs: Long, bytes: Long) {
      if (durationMs <= 0 || bytes <= 0) return
      transfers.addLast(Transfer(durationMs, bytes * 8000.0 / durationMs))
      downloadMs += durationMs
      while (downloadMs - transfers.first().durationMs >= policy.upgradeDownloadMs) {
        downloadMs -= transfers.removeFirst().durationMs
      }
      upgradeBudgetBps = if (downloadMs >= policy.upgradeDownloadMs) {
        transfers.minOf { it.rateBps } * policy.bandwidthFraction
      } else 0.0
    }

    @Synchronized fun rebuffer(atMs: Long) {
      if (atMs == C.TIME_UNSET || atMs == lastRebufferMs) return
      lastRebufferMs = atMs
      resumeLevel = (resumeLevel + 1).coerceAtMost(policy.resumeMs.lastIndex)
      smoothFromMs = null
      clearTransfers()
      Log.d("vela-media3", "adaptive vod rebuffer resumeMs=${policy.resumeMs[resumeLevel]}")
    }

    @Synchronized fun playback(positionMs: Long?) {
      if (positionMs == null) {
        smoothFromMs = null
      } else {
        val start = smoothFromMs ?: positionMs.also { smoothFromMs = it }
        if (positionMs - start >= policy.smoothPlaybackMs) resumeLevel = 0
      }
    }

    @Synchronized fun clearTransfers() {
      transfers.clear()
      downloadMs = 0
      upgradeBudgetBps = 0.0
    }
  }

  fun loadControl(buffering: PlaybackBuffering, targetBytes: Int): LoadControl = object : DefaultLoadControl(
    DefaultAllocator(true, C.DEFAULT_BUFFER_SEGMENT_SIZE),
    buffering.minimumMs, buffering.minimumMs, buffering.maximumMs, buffering.maximumMs,
    buffering.startMs, buffering.startMs, buffering.resumeMs, buffering.resumeMs,
    targetBytes, buffering.prioritizeTime, buffering.prioritizeTime,
    DefaultLoadControl.DEFAULT_BACK_BUFFER_DURATION_MS, DefaultLoadControl.DEFAULT_RETAIN_BACK_BUFFER_FROM_KEYFRAME,
    mapOf(PlayerId.PRELOAD.name to DefaultLoadControl.DEFAULT_TARGET_BUFFER_BYTES_FOR_PRELOAD),
  ) {
    private val period = Timeline.Period()
    private val window = Timeline.Window()

    private fun active(parameters: LoadControl.Parameters): Item? {
      val current = item ?: return null
      parameters.timeline.getPeriodByUid(parameters.mediaPeriodId.periodUid, period)
      parameters.timeline.getWindow(period.windowIndex, window)
      return current.takeIf { window.mediaItem.mediaId == it.id }
    }

    override fun shouldContinueLoading(parameters: LoadControl.Parameters): Boolean {
      val current = active(parameters)
      current?.rebuffer(parameters.lastRebufferRealtimeMs)
      // The default byte target can stop loading before the requested resume time.
      return (current != null && parameters.rebuffering && !ready(parameters, current)) ||
        super.shouldContinueLoading(parameters)
    }

    override fun shouldStartPlayback(parameters: LoadControl.Parameters): Boolean {
      val current = active(parameters)
      if (current == null || !parameters.rebuffering) return super.shouldStartPlayback(parameters)
      current.rebuffer(parameters.lastRebufferRealtimeMs)
      return ready(parameters, current)
    }

    private fun ready(parameters: LoadControl.Parameters, current: Item): Boolean =
      parameters.bufferedDurationUs >= current.policy.resumeMs[current.resumeLevel] * 1000L * parameters.playbackSpeed
  }

  val tracks = object : AdaptiveTrackSelection.Factory() {
    override fun createAdaptiveTrackSelection(
      group: TrackGroup, tracks: IntArray, type: Int, meter: BandwidthMeter,
      checkpoints: ImmutableList<AdaptiveTrackSelection.AdaptationCheckpoint>,
    ): AdaptiveTrackSelection {
      val current = item
      return if (group.type == C.TRACK_TYPE_VIDEO && current != null) VideoSelection(group, tracks, type, meter, checkpoints, current)
      else super.createAdaptiveTrackSelection(group, tracks, type, meter, checkpoints)
    }
  }

  private inner class VideoSelection(
    group: TrackGroup, tracks: IntArray, type: Int, meter: BandwidthMeter,
    checkpoints: List<AdaptiveTrackSelection.AdaptationCheckpoint>,
    private val boundItem: Item,
  ) : AdaptiveTrackSelection(
    group, tracks, type, meter, 0L, Int.MAX_VALUE.toLong(), DEFAULT_MIN_DURATION_TO_RETAIN_AFTER_DISCARD_MS.toLong(),
    DEFAULT_MAX_WIDTH_TO_DISCARD, DEFAULT_MAX_HEIGHT_TO_DISCARD, DEFAULT_BANDWIDTH_FRACTION, 1f, checkpoints, Clock.DEFAULT,
  ) {
    private var bufferedUs = 0L
    private var previousBitrate = 0
    private var lowerCap = Int.MAX_VALUE
    private var holdUntilMs = 0L
    private var seenRebufferMs = C.TIME_UNSET
    private var pendingChunk: Chunk? = null
    private var pendingSinceMs = 0L

    override fun updateSelectedTrack(
      playbackPositionUs: Long, bufferedDurationUs: Long, availableDurationUs: Long,
      queue: List<MediaChunk>, mediaChunkIterators: Array<out MediaChunkIterator>,
    ) {
      val now = SystemClock.elapsedRealtime()
      bufferedUs = bufferedDurationUs
      previousBitrate = queue.lastOrNull()?.trackFormat?.bitrate ?: 0
      item?.takeIf { it === boundItem }?.let { current ->
        val rebuffer = current.lastRebufferMs
        if (rebuffer != C.TIME_UNSET && rebuffer != seenRebufferMs) {
          seenRebufferMs = rebuffer
          holdLower(current, previousBitrate.takeIf { it > 0 } ?: selectedFormat.bitrate, now)
        }
      }
      super.updateSelectedTrack(playbackPositionUs, bufferedDurationUs, availableDurationUs, queue, mediaChunkIterators)
      // Keep the lowest rung actually chosen during the hold.
      if (now < holdUntilMs) lowerCap = minOf(lowerCap, selectedFormat.bitrate)
    }

    override fun canSelectFormat(format: Format, trackBitrate: Int, effectiveBitrate: Long): Boolean {
      val current = item?.takeIf { it === boundItem } ?: return super.canSelectFormat(format, trackBitrate, effectiveBitrate)
      val holding = SystemClock.elapsedRealtime() < holdUntilMs
      val budget = effectiveBitrate * current.policy.bandwidthFraction / DEFAULT_BANDWIDTH_FRACTION
      if (trackBitrate > budget || (holding && trackBitrate > lowerCap)) return false
      // With no media queued yet, prove the connection before opening above the bottom rung.
      if (previousBitrate <= 0 || trackBitrate > previousBitrate) {
        return !holding && bufferedUs >= current.policy.upgradeBufferMs * 1000L && trackBitrate <= current.upgradeBudgetBps
      }
      return true
    }

    override fun shouldCancelChunkLoad(playbackPositionUs: Long, loadingChunk: Chunk, queue: List<MediaChunk>): Boolean {
      val current = item?.takeIf { it === boundItem } ?: return false
      if (loadingChunk !is MediaChunk || loadingChunk.startTimeUs == C.TIME_UNSET || loadingChunk.endTimeUs == C.TIME_UNSET) return false
      val now = SystemClock.elapsedRealtime()
      if (pendingChunk !== loadingChunk) {
        pendingChunk = loadingChunk
        pendingSinceMs = now
      }
      val durationUs = loadingChunk.endTimeUs - loadingChunk.startTimeUs
      val format = loadingChunk.trackFormat ?: return false
      // The playback queue can see a completion before its analytics event reaches the app thread.
      val previous = queue.lastOrNull { it !== loadingChunk && it.trackFormat?.id == format.id && it.isLoadCompleted }
      previous?.let { current.abandon.loaded(format.id, it.bytesLoaded()) }
      if (!current.abandon.shouldAbandon(format.id, durationUs, current.targetDurationUs(format.id), now - pendingSinceMs)) return false
      val bitrate = format.bitrate
      val lower = holdLower(current, bitrate, now)
      if (lower) {
        current.clearTransfers()
        Log.d("vela-media3", "adaptive vod cancel bitrate=$bitrate cap=$lowerCap loadMs=${now - pendingSinceMs} segmentMs=${durationUs / 1000}")
      }
      return lower
    }

    private fun holdLower(current: Item, bitrate: Int, now: Long): Boolean {
      val lower = (0 until length()).filter { !isTrackExcluded(it, now) }
        .map { getFormat(it).bitrate }.filter { it in 1 until bitrate }.maxOrNull()
      val cap = lower ?: bitrate
      lowerCap = if (now < holdUntilMs) minOf(lowerCap, cap) else cap
      holdUntilMs = now + current.policy.holdAfterStallMs
      return lower != null
    }
  }
}
