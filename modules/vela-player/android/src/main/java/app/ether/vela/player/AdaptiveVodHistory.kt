package app.ether.vela.player

import android.content.Context
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.Uri
import java.net.URI

/** Stores only the origin, connection class, estimated rate and observation time. */
internal class AdaptiveVodHistory(context: Context, url: Uri, private val policy: AdaptiveVodPolicy) {
  private val connectivity = context.getSystemService(ConnectivityManager::class.java)
  private val network = connectivity?.activeNetwork
  private val capabilities = connectivity?.getNetworkCapabilities(network)
  private val transport = when {
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_ETHERNET) == true -> "ethernet"
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_WIFI) == true -> "wifi"
    capabilities?.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR) == true -> "cellular"
    else -> null
  }
  val unmetered = connectivity?.isActiveNetworkMetered == false && transport in listOf("wifi", "ethernet")
  private val prefs = context.getSharedPreferences("adaptive_vod_verified_throughput", Context.MODE_PRIVATE)
  private val key = url.host?.takeIf { url.scheme == "https" || url.scheme == "http" }?.let { host ->
    transport?.let { "${URI(url.scheme, null, host.lowercase(), url.port, null, null, null)}|$it" }
  }
  private val initialBps = key?.let {
    val ageMs = System.currentTimeMillis() - prefs.getLong("$it/time", 0)
    prefs.getLong(it, 0).takeIf { rate -> rate > 0 && ageMs in 0 until policy.historyMaxAgeMs }
  }

  fun budget(): Double? = initialBps?.takeIf { network == connectivity?.activeNetwork }
    ?.times(policy.bandwidthFraction)

  fun record(bps: Double) {
    if (key == null || network != connectivity?.activeNetwork || !bps.isFinite() || bps <= 0) return
    prefs.edit().putLong(key, bps.toLong()).putLong("$key/time", System.currentTimeMillis()).apply()
  }

  fun invalidate() {
    if (key != null && network == connectivity?.activeNetwork) prefs.edit().remove(key).remove("$key/time").apply()
  }
}
