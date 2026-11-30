package app.ether.vela.player

/** One local PCM fallback per engine, with a short window for HDMI re-handshake notifications. */
internal class AudioSinkRecovery {
  @Volatile var decodeOnly = false
    private set
  private var hdmiTransitionUntilMs = Long.MIN_VALUE
  private var resumeAfterNoisy = false
  private var wantsPlay = false

  // Audio sink callbacks run on the playback thread, before Media3 retries the renderer.
  fun rejectEncodedOutput(): Boolean {
    if (decodeOnly) return false
    decodeOnly = true
    return true
  }

  fun hdmiTransition(nowMs: Long) {
    hdmiTransitionUntilMs = nowMs + 5_000
  }

  fun requestPlay(playing: Boolean) {
    wantsPlay = playing
    resumeAfterNoisy = false
  }

  fun onPlaybackStopped(audioBecomingNoisy: Boolean, nowMs: Long): Boolean {
    resumeAfterNoisy = audioBecomingNoisy && wantsPlay && nowMs < hdmiTransitionUntilMs
    return resumeAfterNoisy
  }

  fun takeResumeAfterNoisy(): Boolean {
    val resume = resumeAfterNoisy
    resumeAfterNoisy = false
    return resume
  }
}
