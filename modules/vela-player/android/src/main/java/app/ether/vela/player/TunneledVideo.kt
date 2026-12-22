package app.ether.vela.player

import java.util.Locale

internal object TunneledVideo {
  private const val AVC = "video/avc"
  private const val HEVC = "video/hevc"

  /** Null means the plan leaves at least one possible video codec unknown. */
  fun requiredMimes(plan: PlaybackPlan?): Set<String>? {
    val codecs = when {
      plan == null || plan.audioOnly -> return null
      plan.live || plan.catchUp || plan.timeshiftClock != null -> return setOf(AVC, HEVC)
      else -> {
        val path = plan.selectedPath ?: return null
        when {
          path.adaptive || plan.ladderSize > 0 -> {
            if (plan.ladder.size != plan.ladderSize) return null
            path.qualities.map { it.codec } + plan.ladder.map { rung ->
              // Ether's ladder describes ordering and bandwidth. Its qualities describe the codecs.
              rung.videoCodec ?: path.qualities.singleOrNull {
                it.height == rung.height && it.bandwidth == rung.bandwidth
              }?.codec
            }
          }
          path.transport == "file" && path.kind != "transcode" ->
            listOf(path.originalVideoCodec ?: path.qualityVideoCodec)
          else -> {
            val fixed = path.initialRenditionId?.let { id -> path.qualities.singleOrNull { it.id == id } }
              ?: path.url?.let { url -> path.qualities.singleOrNull { it.url == url } }
            when {
              fixed != null || path.initialRenditionId != null -> listOf(fixed?.codec ?: path.qualityVideoCodec)
              path.qualities.size == 1 -> listOf(path.qualities.single().codec ?: path.qualityVideoCodec)
              path.qualities.isNotEmpty() -> path.qualities.map { it.codec }
              else -> listOf(path.qualityVideoCodec ?: path.originalVideoCodec.takeUnless { path.kind == "transcode" })
            }
          }
        }
      }
    }
    if (codecs.isEmpty()) return null
    return codecs.mapTo(linkedSetOf()) { mime(it) ?: return null }
  }

  fun unsupported(required: Set<String>, supports: (String) -> Boolean): Set<String> =
    required.filterNotTo(linkedSetOf(), supports)

  private fun mime(codec: String?): String? {
    val name = codec?.trim()?.lowercase(Locale.ROOT) ?: return null
    return when (if (name.startsWith("video/")) name else name.substringBefore('.')) {
      "h264", "avc", "avc1", "avc3", AVC -> AVC
      "h265", "hevc", "hvc1", "hev1", HEVC -> HEVC
      "av1", "av01", "video/av01" -> "video/av01"
      "vp9", "vp09", "video/x-vnd.on2.vp9" -> "video/x-vnd.on2.vp9"
      "vp8", "vp08", "video/x-vnd.on2.vp8" -> "video/x-vnd.on2.vp8"
      "dvh1", "dvhe", "dvav", "dva1", "dav1", "dolbyvision", "video/dolby-vision" -> "video/dolby-vision"
      "mpeg2", "mpeg2video", "video/mpeg2" -> "video/mpeg2"
      "mpeg4", "mp4v", "video/mp4v-es" -> "video/mp4v-es"
      "vc1", "vc-1", "video/wvc1" -> "video/wvc1"
      else -> null
    }
  }
}
