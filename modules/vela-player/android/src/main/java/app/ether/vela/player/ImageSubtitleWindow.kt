package app.ether.vela.player

import android.os.Handler
import android.util.Base64
import androidx.media3.common.text.CueGroup
import androidx.media3.extractor.text.SubtitleParser
import androidx.media3.extractor.text.pgs.PgsParser
import java.util.concurrent.Executors
import java.util.concurrent.Future

internal data class PgsDisplaySet(val titleMs: Double, val segments: String)

internal data class PgsPlaybackWindow(
  val sessionId: String,
  val sourceGeneration: Int,
  val trackId: String,
  val startMs: Double,
  val endMs: Double,
  val displays: List<PgsDisplaySet>,
) {
  companion object {
    fun from(value: Map<String, Any?>?): PgsPlaybackWindow? {
      value ?: return null
      return PgsPlaybackWindow(
        value.text("sessionId") ?: return null,
        value.int("sourceGeneration") ?: return null,
        value.text("trackId") ?: return null,
        value.number("startMs") ?: return null,
        value.number("endMs") ?: return null,
        value.objects("displays").mapNotNull {
          PgsDisplaySet(it.number("titleMs") ?: return@mapNotNull null,
            it.text("segments") ?: return@mapNotNull null)
        },
      )
    }
  }
}

/** Uses the same decoder and CueGroup output as Media3's embedded PGS. */
internal class ImageSubtitleWindow(
  private val main: Handler,
  private val titleMillis: () -> Double?,
  private val output: (CueGroup) -> Unit,
) {
  private val worker = Executors.newSingleThreadExecutor()
  private var window: PgsPlaybackWindow? = null
  private var active: PgsDisplaySet? = null
  private var pending: Future<*>? = null
  private var generation = 0
  private val tick = object : Runnable {
    override fun run() {
      if (window == null) return
      update()
      main.postDelayed(this, 50)
    }
  }

  fun seek() = show(null)

  fun set(value: PgsPlaybackWindow?) {
    if (window === value) return
    window = value
    main.removeCallbacks(tick)
    if (value == null) show(null) else main.post(tick)
  }

  private fun display(): PgsDisplaySet? {
    val window = window ?: return null
    val time = titleMillis() ?: return null
    if (time >= window.endMs || (window.startMs > 0 && time < window.startMs)) return null
    return window.displays.lastOrNull { it.titleMs <= time }
  }

  private fun update() = show(display())

  private fun show(set: PgsDisplaySet?) {
    if (set == active) return
    active = set
    val epoch = ++generation
    pending?.cancel(false)
    output(CueGroup.EMPTY_TIME_ZERO)
    if (set == null || set.segments.isEmpty()) return
    pending = worker.submit {
      val result = runCatching {
        var group = CueGroup.EMPTY_TIME_ZERO
        PgsParser().parse(Base64.decode(set.segments, Base64.DEFAULT), SubtitleParser.OutputOptions.allCues()) {
          group = CueGroup(it.cues, (set.titleMs * 1000).toLong())
        }
        group
      }.getOrDefault(CueGroup.EMPTY_TIME_ZERO)
      main.post { if (epoch == generation && display() == set) output(result) }
    }
  }

  fun release() {
    set(null)
    worker.shutdownNow()
  }
}
