package app.ether.vela.controls

import android.content.Context
import android.graphics.Canvas
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import app.ether.vela.player.PlaybackControls
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView

internal class NativeControlsLayer(context: Context, appContext: AppContext) :
  ExpoView(context, appContext), PlaybackControls.KeyObserver {
  private var shown = false
  private var armed = false
  private var keyTime = -1L
  var still = false
  var diagnostics = false

  fun show(value: Boolean) {
    shown = value
    paintVisibility(value, instant = value)
  }

  fun arm(value: Boolean) { armed = value }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    PlaybackControls.addKeyObserver(this)
    paintVisibility(shown, instant = true)
  }

  override fun onDetachedFromWindow() {
    PlaybackControls.removeKeyObserver(this)
    animate().cancel()
    super.onDetachedFromWindow()
  }

  override fun key(root: View, event: KeyEvent) {
    if (!armed || rootView !== root || !hasWindowFocus() || event.action != KeyEvent.ACTION_DOWN ||
      event.keyCode == KeyEvent.KEYCODE_BACK || event.keyCode == KeyEvent.KEYCODE_MENU) return
    if (diagnostics && visibility != VISIBLE) keyTime = event.eventTime
    paintVisibility(true, instant = true)
  }

  override fun onTouchEvent(event: MotionEvent): Boolean = false

  private fun paintVisibility(value: Boolean, instant: Boolean) {
    if (value && visibility == VISIBLE && alpha == 1f) return
    animate().cancel()
    if (value) {
      visibility = VISIBLE
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_AUTO
      descendantFocusability = FOCUS_AFTER_DESCENDANTS
    } else {
      importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
      descendantFocusability = FOCUS_BLOCK_DESCENDANTS
    }
    if (instant || still) {
      alpha = if (value) 1f else 0f
      visibility = if (value) VISIBLE else INVISIBLE
    } else {
      animate().alpha(0f).setDuration(420).withEndAction { if (!shown) visibility = INVISIBLE }.start()
    }
  }

  override fun dispatchDraw(canvas: Canvas) {
    super.dispatchDraw(canvas)
    if (keyTime >= 0) {
      Log.i("VelaControls", "Vela native controls key $keyTime drawn ${SystemClock.uptimeMillis()}")
      keyTime = -1
    }
  }
}
