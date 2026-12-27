// The width a video's picture is drawn at. Many DVD copies and some Blu-ray ones store the picture narrower than it
// is and say by how much each pixel is stretched. Pure.
package app.ether.vela.player

internal object VideoShape {
  /** The coded width with its pixels' width-to-height ratio applied; a missing or senseless ratio leaves it as it is. */
  fun displayWidth(width: Long, pixelRatio: Float): Long =
    if (width > 0 && pixelRatio.isFinite() && pixelRatio > 0f) maxOf(1L, Math.round(width.toDouble() * pixelRatio)) else width
}
