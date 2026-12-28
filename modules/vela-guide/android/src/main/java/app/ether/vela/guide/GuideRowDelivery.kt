package app.ether.vela.guide

internal data class GuideRowDelta(val base: Int, val keep: Map<String, Int>)

/** Decode can drop any intermediate frame. A delta is applicable when every omitted row is
 * still present at the stated revision, even if the sender used an older acknowledgement. */
internal class GuideRowDelivery {
  private var latest = 0
  private val revisions = object : LinkedHashMap<String, Int>(256, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Int>?): Boolean = size > 256
  }

  enum class Decision { Apply, Skip, Full }

  fun accept(delivery: Int, delta: GuideRowDelta?, changed: List<String>, retained: (String) -> Boolean): Decision {
    if (delivery > 0 && delivery <= latest) return Decision.Skip
    if (delta == null || delta.base == 0) {
      if (delta?.keep?.isNotEmpty() == true) return Decision.Full
      revisions.clear()
    } else if (delta.base > latest || delta.keep.any { (id, revision) -> revisions[id] != revision || !retained(id) }) {
      return Decision.Full
    }
    latest = delivery
    for (id in changed) revisions[id] = delivery
    return Decision.Apply
  }
}
