package app.ether.vela.list

internal data class Row(
  val id: String, val title: String, val kind: String,
  val detail: String, val extra: String, val leading: String, val trailing: String,
  val image: String, val checked: Boolean, val marked: Boolean, val disabled: Boolean,
  val progress: Float, val label: String, val testId: String,
) {
  val canSelect get() = kind != "heading" && !disabled
}

internal data class Rows(val generation: Long, val values: List<Row>, val indices: Map<String, Int>)

internal fun nextSelectable(rows: List<Row>, from: Int, step: Int): Int {
  var index = from + step
  while (index in rows.indices) {
    if (rows[index].canSelect) return index
    index += step
  }
  return -1
}
