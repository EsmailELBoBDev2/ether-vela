package app.ether.vela.controls

import org.json.JSONObject

internal data class ControlsModel(
  val generation: Int,
  val session: String,
  val source: Int,
  val label: String,
  val back: Double,
  val forward: Double,
  val marks: DoubleArray,
  val font: String,
  val fontSize: Float,
  val trackHeight: Float,
  val labelHeight: Float,
  val thumbRadius: Float,
  val strong: Int,
  val track: Int,
  val ink: Int,
  val secondary: Int,
  val accent: Int,
  val page: Int,
) {
  companion object {
    fun decode(payload: String): ControlsModel {
      val envelope = JSONObject(payload)
      val body = JSONObject(envelope.getString("body"))
      val marks = body.getJSONArray("marks")
      return ControlsModel(envelope.getInt("generation"), body.getString("session"), body.getInt("source"),
        body.getString("label"), body.getDouble("back"), body.getDouble("forward"),
        DoubleArray(marks.length()) { marks.getDouble(it) }, body.optString("font"),
        body.getDouble("fontSize").toFloat(), body.getDouble("trackHeight").toFloat(),
        body.getDouble("labelHeight").toFloat(), body.getDouble("thumbRadius").toFloat(),
        body.getLong("strong").toInt(), body.getLong("track").toInt(), body.getLong("ink").toInt(),
        body.getLong("secondary").toInt(), body.getLong("accent").toInt(), body.getLong("page").toInt())
    }
  }
}
