package app.ether.vela.artwork

import kotlin.math.roundToInt

private const val MAX_DECODE_DENSITY = 2f

internal data class ArtworkDecode(val width: Int, val height: Int, val radius: Int)

// View dimensions and radius are already in display pixels. Keep all three
// in the same bitmap coordinate system when limiting texture size.
// Only a viewing-distance screen (a TV) is capped: up close, phones and tablets keep full density.
internal fun artworkDecode(width: Int, height: Int, radius: Int, density: Float, distant: Boolean = true): ArtworkDecode {
  val scale = if (distant) minOf(1f, MAX_DECODE_DENSITY / density) else 1f
  fun pixels(value: Int) = (value * scale).roundToInt().coerceAtLeast(1)
  return ArtworkDecode(pixels(width), pixels(height), if (radius > 0) pixels(radius) else 0)
}
