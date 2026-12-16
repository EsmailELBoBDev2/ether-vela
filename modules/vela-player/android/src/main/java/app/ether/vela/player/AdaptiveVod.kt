package app.ether.vela.player

import android.os.SystemClock
import android.util.Log
import androidx.media3.common.C
import androidx.media3.common.Format
import androidx.media3.common.Timeline
import androidx.media3.common.TrackGroup
import androidx.media3.common.util.Clock
import androidx.media3.datasource.DataSpec
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.LoadControl
import androidx.media3.exoplayer.analytics.PlayerId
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

  class Item(
    val id: String, val policy: AdaptiveVodPolicy, val history: AdaptiveVodHistory, val transcode: Boolean, val probe: AdaptiveVodProbe?,
  ) {
    val abandon = AdaptiveVodAbandon(policy)
    @Volatile var targetDurationUs = 0L

    val throughput = AdaptiveVodThroughput(policy)
    @Volatile var resumeLevel = 0
      private set
    @Volatile var lastRebufferMs = C.TIME_UNSET
      private set
    private var smoothFromMs: Long? = null

    private data class BufferObservation(val bitrate: Int, val bufferMs: Long, val growing: Boolean)
    @Volatile private var observation: BufferObservation? = null

    @Synchronized fun loaded(spec: DataSpec, completedMs: Long, bitrate: Int?, bufferMs: Long) {
      if (bitrate != null && bitrate > 0) {
        val previous = observation
        val growing = previous?.bitrate == bitrate && bufferMs - previous.bufferMs >= policy.minTranscodeBufferGrowthMs
        observation = BufferObservation(bitrate, bufferMs, growing)
      }
      throughput.loaded(spec, completedMs)?.let(history::record)
    }

    fun canGrowOn(bitrate: Int): Boolean =
      !transcode || observation?.let { it.bitrate == bitrate && it.growing } == true

    fun needsStartup(format: Format): Boolean = transcode && !abandon.hasLoaded(format.id)

    @Synchronized fun rebuffer(atMs: Long) {
      if (atMs == C.TIME_UNSET || atMs == lastRebufferMs) return
      lastRebufferMs = atMs
      resumeLevel = (resumeLevel + 1).coerceAtMost(policy.resumeMs.lastIndex)
      smoothFromMs = null
      clearTransfers()
      history.invalidate()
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
      observation = null
      probe?.reset()
      throughput.clear()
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
    private var previousFormat: Format? = null
    private val previousBitrate get() = previousFormat?.bitrate ?: 0
    private var speed = 1f

    override fun onPlaybackSpeed(playbackSpeed: Float) {
      super.onPlaybackSpeed(playbackSpeed)
      speed = playbackSpeed
    }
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
      previousFormat = queue.lastOrNull()?.trackFormat
      item?.takeIf { it === boundItem }?.let { current ->
        val rebuffer = current.lastRebufferMs
        if (rebuffer != C.TIME_UNSET && rebuffer != seenRebufferMs) {
          seenRebufferMs = rebuffer
          holdLower(current, previousBitrate.takeIf { it > 0 } ?: selectedFormat.bitrate, now)
        }
        val nextUs = queue.lastOrNull()?.endTimeUs
        if (now >= holdUntilMs && nextUs != null && current.canGrowOn(previousBitrate)) {
          val estimate = current.throughput.snapshot(now)
          val bufferMs = bufferedUs / (1000.0 * speed)
          val higher = (0 until length()).filter { !isTrackExcluded(it, now) }
            .map(::getFormat).filter { it.bitrate > previousBitrate }
          val fast = higher.filter { it.bitrate <= fastBudget(current, estimate) }
          val sustained = higher.lastOrNull()?.takeIf {
            bufferMs >= current.policy.upgradeBufferMs && it.bitrate <= estimate.sustainedBps * current.policy.bandwidthFraction
          }
          current.probe?.request(fast.ifEmpty { listOfNotNull(sustained) }, nextUs, now, bufferMs)
        }
      }
      super.updateSelectedTrack(playbackPositionUs, bufferedDurationUs, availableDurationUs, queue, mediaChunkIterators)
      // Keep the lowest rung actually chosen during the hold.
      if (now < holdUntilMs) lowerCap = minOf(lowerCap, selectedFormat.bitrate)
    }

    override fun canSelectFormat(format: Format, trackBitrate: Int, effectiveBitrate: Long): Boolean {
      val current = item?.takeIf { it === boundItem } ?: return super.canSelectFormat(format, trackBitrate, effectiveBitrate)
      val now = SystemClock.elapsedRealtime()
      val holding = now < holdUntilMs
      if (holding) {
        val capped = (0 until length()).firstOrNull { !isTrackExcluded(it, now) && getFormat(it).bitrate <= lowerCap }
        return capped != null && format == getFormat(capped)
      }
      val estimate = current.throughput.snapshot(now)
      if (previousBitrate <= 0) {
        val opening = current.history.budget()
        return if (opening != null) trackBitrate > 0 && trackBitrate <= opening
        else current.history.unmetered && format.height in 1..current.policy.coldHeight
      }
      if (format.bitrate > previousBitrate) {
        if (!current.canGrowOn(previousBitrate) ||
          (current.probe != null && !current.probe.permits(format.bitrate, now, bufferedUs / (1000.0 * speed)))) return false
        val bufferMs = if (current.needsStartup(format) && current.probe == null) current.policy.unopenedUpgradeBufferMs
          else current.policy.fastUpgradeBufferMs
        if (bufferedUs >= bufferMs * 1000L * speed && trackBitrate <= fastBudget(current, estimate)) return true
        val next = (0 until length()).filter { !isTrackExcluded(it, now) }
          .map { getFormat(it).bitrate }.filter { it > previousBitrate }.minOrNull()
        return next != null && format.bitrate == next &&
          bufferedUs >= current.policy.upgradeBufferMs * 1000L * speed &&
          trackBitrate <= estimate.sustainedBps * current.policy.bandwidthFraction
      }
      val confirmedBudget = estimate.downgradeBps * current.policy.bandwidthFraction
      if (confirmedBudget <= 0 || previousBitrate <= confirmedBudget) return format.bitrate == previousBitrate
      val lower = (0 until length()).filter { !isTrackExcluded(it, now) }.map(::getFormat).firstOrNull {
        it.bitrate in 1 until previousBitrate && it.bitrate <= confirmedBudget &&
          (!current.needsStartup(it) || bufferedUs < current.policy.unopenedUpgradeBufferMs * 1000L * speed) &&
          (!current.transcode || it.height != previousFormat?.height ||
            confirmedBudget * current.policy.sameHeightDowngradeMargin < previousBitrate)
      }
      return format.bitrate == (lower?.bitrate ?: previousBitrate)
    }

    private fun fastBudget(current: Item, estimate: AdaptiveVodThroughput.Estimate): Double =
      estimate.confirmedBps * current.policy.bandwidthFraction / current.policy.fastUpgradeMargin

    override fun evaluateQueueSize(playbackPositionUs: Long, queue: List<MediaChunk>): Int {
      val current = item?.takeIf { it === boundItem } ?: return queue.size
      val now = SystemClock.elapsedRealtime()
      if (now < holdUntilMs || queue.size < 2) return queue.size
      val retainUs = current.policy.retainBufferMs * 1000L * speed
      val budget = fastBudget(current, current.throughput.snapshot(now))
      val bitrates = (0 until length()).map { getFormat(it).bitrate }.filter { it > 0 }.distinct().sorted()
      val upper = queue.last()
      val targetRank = bitrates.indexOf(upper.trackFormat?.bitrate ?: 0)
      if (!upper.isLoadCompleted || !current.canGrowOn(upper.trackFormat?.bitrate ?: 0) || targetRank < current.policy.replaceMinRungs || bitrates[targetRank] > budget) return queue.size
      if ((0 until length()).none { getFormat(it).bitrate == bitrates[targetRank] && !isTrackExcluded(it, now) }) return queue.size
      // The new rendition has delivered a segment. Refill an earlier boundary only while
      // enough playable lower-rung video remains and we can move the upgrade forward.
      val firstUpper = queue.indexOfFirst { (it.trackFormat?.bitrate ?: 0) >= bitrates[targetRank] }
      for (index in 1 until firstUpper) {
        val chunk = queue[index]
        val rank = bitrates.indexOf(chunk.trackFormat?.bitrate ?: 0)
        if (rank >= 0 && targetRank - rank >= current.policy.replaceMinRungs &&
          chunk.startTimeUs != C.TIME_UNSET && chunk.startTimeUs - playbackPositionUs >= retainUs) return index
      }
      return queue.size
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
      val elapsedMs = now - pendingSinceMs
      val openingSlow = queue.none { it !== loadingChunk && it.isLoadCompleted } &&
        elapsedMs > maxOf(current.policy.openingAbandonMinMs.toDouble(), durationUs / 1000.0 * 1.5)
      if (!openingSlow && !current.abandon.shouldAbandon(format.id, durationUs, current.targetDurationUs, elapsedMs)) return false
      val bitrate = format.bitrate
      val lower = holdLower(current, bitrate, now)
      if (lower) {
        current.clearTransfers()
        current.history.invalidate()
        Log.d("vela-media3", "adaptive vod cancel bitrate=$bitrate cap=$lowerCap loadMs=${now - pendingSinceMs} segmentMs=${durationUs / 1000}")
      }
      return lower
    }

    private fun holdLower(current: Item, bitrate: Int, now: Long): Boolean {
      val lowerFormats = (0 until length()).filter { !isTrackExcluded(it, now) }
        .map(::getFormat).filter { it.bitrate in 1 until bitrate }
      val lower = (lowerFormats.firstOrNull { !current.needsStartup(it) } ?: lowerFormats.firstOrNull())?.bitrate
      val cap = lower ?: bitrate
      lowerCap = if (now < holdUntilMs) minOf(lowerCap, cap) else cap
      holdUntilMs = now + current.policy.holdAfterStallMs
      return lower != null
    }
  }
}
