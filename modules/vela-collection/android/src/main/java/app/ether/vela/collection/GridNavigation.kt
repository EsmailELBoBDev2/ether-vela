package app.ether.vela.collection

internal data class Position(val lane: String, val index: Int)

internal fun gridDestination(index: Int, total: Int, columns: Int, across: Int, vertical: Int): Int? {
  if (across != 0) return (index + across).takeIf { it in 0 until total && it / columns == index / columns }
  val start = (index / columns + vertical) * columns
  return if (start in 0 until total) minOf(start + index % columns, total - 1) else null
}
