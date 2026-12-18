package app.ether.vela.artwork

import kotlin.math.roundToInt

private const val MAX_DECODE_DENSITY = 2f

internal data class ArtworkDecode(val width: Int, val height: Int, val radius: Int)

// View dimensions and radius are already in display pixels. Keep all three
// in the same bitmap coordinate system when limiting texture size.
internal fun artworkDecode(width: Int, height: Int, radius: Int, density: Float): ArtworkDecode {
  val scale = minOf(1f, MAX_DECODE_DENSITY / density)
  fun pixels(value: Int) = (value * scale).roundToInt().coerceAtLeast(1)
  return ArtworkDecode(pixels(width), pixels(height), if (radius > 0) pixels(radius) else 0)
}
