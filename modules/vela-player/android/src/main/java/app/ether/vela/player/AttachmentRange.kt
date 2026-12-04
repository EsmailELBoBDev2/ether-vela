package app.ether.vela.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import java.io.EOFException

internal fun readAttachmentRange(factory: DataSource.Factory, uri: Uri, position: Long, length: Int): ByteArray {
  if (length == 0) return ByteArray(0)
  val source = factory.createDataSource()
  try {
    source.open(DataSpec.Builder().setUri(uri).setPosition(position).setLength(length.toLong()).build())
    val buffer = ByteArray(length)
    var filled = 0
    while (filled < length) {
      // A server may clip the last bounded range to EOF. The EBML reader handles short probes.
      val count = try { source.read(buffer, filled, length - filled) } catch (_: EOFException) { break }
      if (count == C.RESULT_END_OF_INPUT) break
      filled += count
    }
    return if (filled == length) buffer else buffer.copyOf(filled)
  } finally { source.close() }
}
