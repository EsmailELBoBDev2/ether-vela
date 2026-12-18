package app.ether.vela.player

import android.app.ActivityManager
import android.content.Context
import android.hardware.display.DisplayManager
import android.media.MediaCodecInfo
import android.media.MediaCodecList
import android.os.Build
import android.view.Display

internal object DiagnosticFacts {
  @Suppress("DEPRECATION")
  fun read(context: Context): Map<String, Any> {
    val memory = ActivityManager.MemoryInfo()
    context.getSystemService(ActivityManager::class.java)?.getMemoryInfo(memory)
    val display = context.getSystemService(DisplayManager::class.java)?.getDisplay(Display.DEFAULT_DISPLAY)
    val metrics = context.resources.displayMetrics
    val mode = display?.mode
    val device = mapOf(
      "manufacturer" to Build.MANUFACTURER,
      "model" to Build.MODEL,
      "os" to "Android",
      "osVersion" to Build.VERSION.RELEASE,
      "abi" to Build.SUPPORTED_ABIS.joinToString(", "),
      "memoryMb" to (memory.totalMem / (1024 * 1024)).toInt(),
      "display" to mapOf(
        "width" to (mode?.physicalWidth ?: metrics.widthPixels),
        "height" to (mode?.physicalHeight ?: metrics.heightPixels),
        "density" to metrics.density.toDouble(),
        "hdr" to PlayerCapabilities.displayHdr(context),
      ),
    )
    return buildMap {
      put("device", device)
      put("decoders", runCatching { decoders() }.getOrDefault(emptyList()))
      runCatching { AudioRoute.probe(context) }.getOrNull()?.let { route ->
        put("audio", mapOf("passthrough" to route.passthrough.sorted(), "channels" to route.maxChannels))
      }
    }
  }

  private fun decoders(): List<Map<String, Any>> =
    MediaCodecList(MediaCodecList.ALL_CODECS).codecInfos.filterNot { codec ->
      codec.isEncoder || (Build.VERSION.SDK_INT >= 29 && codec.isAlias)
    }.flatMap { codec ->
      codec.supportedTypes.filter { it.startsWith("video/") || it.startsWith("audio/") }.mapNotNull { mime ->
        val caps = runCatching { codec.getCapabilitiesForType(mime) }.getOrNull() ?: return@mapNotNull null
        buildMap<String, Any> {
          put("mime", mime)
          put("name", codec.name)
          put("hardware", PlayerCapabilities.hardware(codec))
          caps.videoCapabilities?.let {
            put("maxWidth", it.supportedWidths.upper)
            put("maxHeight", it.supportedHeights.upper)
          }
          if (caps.profileLevels.isNotEmpty()) {
            put("profiles", caps.profileLevels.map { profileName(mime, it.profile) }.distinct())
          }
        }
      }
    }

  private val profilePrefixes = mapOf(
    "video/avc" to "AVCProfile", "video/hevc" to "HEVCProfile",
    "video/x-vnd.on2.vp8" to "VP8Profile", "video/x-vnd.on2.vp9" to "VP9Profile",
    "video/av01" to "AV1Profile", "video/dolby-vision" to "DolbyVisionProfile",
    "video/mp4v-es" to "MPEG4Profile", "video/3gpp" to "H263Profile",
    "video/mpeg2" to "MPEG2Profile", "audio/mp4a-latm" to "AACObject",
    "audio/ac4" to "AC4Profile",
  )

  private val profileConstants by lazy {
    MediaCodecInfo.CodecProfileLevel::class.java.fields.filter { it.type == Int::class.javaPrimitiveType }
      .filter { java.lang.reflect.Modifier.isStatic(it.modifiers) }
      .associate { it.name to it.getInt(null) }
  }

  private fun profileName(mime: String, profile: Int): String {
    val prefix = profilePrefixes[mime]
    return profileConstants.entries.firstOrNull { (name, value) ->
      prefix != null && name.startsWith(prefix) && value == profile
    }?.key ?: profile.toString()
  }
}
