package app.ether.vela.player

/** UI-thread playback access for the controls. The caller reuses its clock storage. */
object PlaybackControls {
  interface KeyOwner

  class Clock {
    var position = 0.0
    var duration = 0.0
    var bufferStart = 0.0
    var bufferEnd = 0.0
    var liveStart = 0.0
    var liveEdge = 0.0
    var running = false
  }

  fun read(session: String, source: Int, clock: Clock): Boolean {
    for (view in VelaPlayerView.live) if (view.readControls(session, source, clock)) return true
    return false
  }

  fun perform(session: String, source: Int, action: String, seconds: Double = 0.0): Boolean {
    for (view in VelaPlayerView.live) if (view.performControls(session, source, action, seconds)) return true
    return false
  }
}
