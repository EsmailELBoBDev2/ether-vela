package androidx.media3.datasource
import android.net.Uri
class DataSpec(val uri: Uri, val position: Long = 0, val length: Long = -1) {
  class Builder {
    private lateinit var uri: Uri
    private var position = 0L
    private var length = -1L
    fun setUri(value: Uri) = apply { uri = value }
    fun setPosition(value: Long) = apply { position = value }
    fun setLength(value: Long) = apply { length = value }
    fun build() = DataSpec(uri, position, length)
  }
}
interface DataSource {
  fun open(dataSpec: DataSpec): Long
  fun read(buffer: ByteArray, offset: Int, length: Int): Int
  fun close()
  fun getUri(): Uri?
  fun getResponseHeaders(): Map<String, List<String>>
  interface Factory { fun createDataSource(): DataSource }
}
abstract class BaseDataSource(network: Boolean) : DataSource {
  fun transferInitializing(spec: DataSpec) {}
  fun transferStarted(spec: DataSpec) {}
  fun transferEnded() {}
  fun bytesTransferred(count: Int) {}
}
