package app.ether.vela.player

/** Time positive reads through the last byte, excluding the request wait and EOF bookkeeping. */
internal class MediaBodyTransfer(private val onComplete: (bytes: Long, bodyMs: Double, headersMs: Double?) -> Unit) {
  private val openedNs = System.nanoTime()
  private var headersMs: Double? = null
  private var firstNs = 0L
  private var lastNs = 0L
  private var bytes = 0L

  fun headers() {
    headersMs = (System.nanoTime() - openedNs) / 1_000_000.0
  }

  fun read(count: Int, atNs: Long = System.nanoTime()) {
    if (count <= 0) return
    if (bytes == 0L) firstNs = atNs
    lastNs = atNs
    bytes += count
  }

  fun complete() {
    onComplete(bytes, (lastNs - firstNs) / 1_000_000.0, headersMs)
  }
}
