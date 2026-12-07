// Publish display metrics and window facts from the activity that owns the layout.
const { withMainActivity } = require('expo/config-plugins');

const METRICS = 'com.facebook.react.uimanager.DisplayMetricsHolder.initDisplayMetrics(this)';

function patchDisplayMetrics(source) {
  const marker = '  // Vela activity display metrics';
  if (source.includes(marker)) return source;
  const onCreate = /^( +)super\.onCreate\([^\n]*\)$/m;
  const activity = 'class MainActivity : ReactActivity() {';
  if (!onCreate.test(source) || !source.includes(activity)) {
    throw new Error('Display metrics need the Expo MainActivity template');
  }
  return source.replace(onCreate, (line, indent) => `${line}\n${indent}${METRICS}
${indent}window.decorView.viewTreeObserver.addOnGlobalLayoutListener(velaKeyboardLayout)`)
    .replace(activity, `${activity}
${marker}
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    ${METRICS}
  }

  private val velaVisibleFrame = android.graphics.Rect()
  private val velaWindowOrigin = IntArray(2)
  private var velaKeyboardVisible = false
  private var velaKeyboardFrame: android.graphics.Rect? = null
  private var velaImeEditor: java.lang.ref.WeakReference<com.facebook.react.views.textinput.ReactEditText>? = null
  private var velaKeyboardContext: com.facebook.react.bridge.ReactContext? = null
  private val velaKeyboardLayout = android.view.ViewTreeObserver.OnGlobalLayoutListener {
    velaPublishKeyboardFrame()
  }

  private fun velaIsKeyboardVisible(): Boolean {
    val insets = androidx.core.view.ViewCompat.getRootWindowInsets(window.decorView)
    return if (android.os.Build.VERSION.SDK_INT >= 30 && insets != null)
      insets.isVisible(androidx.core.view.WindowInsetsCompat.Type.ime())
    else velaKeyboardVisible
  }

  private fun velaPublishKeyboardFrame() {
    val context = reactHost?.currentReactContext ?: return
    val decor = window.decorView
    val insets = androidx.core.view.ViewCompat.getRootWindowInsets(decor) ?: return
    if (decor.width == 0 || decor.height == 0) return
    decor.getLocationOnScreen(velaWindowOrigin)
    val left = velaWindowOrigin[0]
    val bottom = velaWindowOrigin[1] + decor.height
    val ime = androidx.core.view.WindowInsetsCompat.Type.ime()
    val frame = if (android.os.Build.VERSION.SDK_INT >= 30) {
      val height = insets.getInsets(ime).bottom
      if (insets.isVisible(ime) && height > 0)
        android.graphics.Rect(left, bottom - height, left + decor.width, bottom)
      else null
    } else {
      // On older Android the IME changes the visible display frame even when the decor
      // keeps its full height. The stable navigation bar is outside the IME rectangle.
      decor.getWindowVisibleDisplayFrame(velaVisibleFrame)
      val navigation = androidx.core.view.WindowInsetsCompat.Type.navigationBars()
      val usableBottom = bottom - insets.getInsetsIgnoringVisibility(navigation).bottom
      if (velaVisibleFrame.width() > 0 && velaVisibleFrame.bottom > velaVisibleFrame.top
          && velaVisibleFrame.bottom < usableBottom)
        android.graphics.Rect(velaVisibleFrame.left, velaVisibleFrame.bottom, velaVisibleFrame.right, usableBottom)
      else null
    }
    // Fire OS can display a floating IME with visible=true and zero bottom inset.
    // Its visibility controls key routing and focus recovery, independently of layout.
    val visible = if (android.os.Build.VERSION.SDK_INT >= 30) insets.isVisible(ime) else frame != null
    if (context === velaKeyboardContext && frame == velaKeyboardFrame && visible == velaKeyboardVisible) return
    val closed = velaKeyboardVisible && !visible
    velaKeyboardContext = context
    velaKeyboardVisible = visible
    velaKeyboardFrame = frame
    if (visible && isVelaTelevision()) {
      (currentFocus as? com.facebook.react.views.textinput.ReactEditText)?.let {
        velaImeEditor = java.lang.ref.WeakReference(it)
      }
    } else if (closed) {
      val editor = velaImeEditor?.get()
      velaImeEditor = null
      // An editor action may already have sent focus to another field or result.
      // Recover only when the window was left without a usable control.
      if (editor != null) decor.post {
        if (!velaIsKeyboardVisible() && editor.isAttachedToWindow && editor.isShown &&
            (velaNoControl(currentFocus) || currentFocus is android.widget.HorizontalScrollView)) {
          editor.requestFocus()
        }
      }
    }
    val density = decor.resources.displayMetrics.density.toDouble()
    val payload = frame?.let {
      com.facebook.react.bridge.Arguments.createMap().apply {
        putDouble("x", it.left / density)
        putDouble("y", it.top / density)
        putDouble("width", it.width() / density)
        putDouble("height", it.height() / density)
      }
    }
    context.emitDeviceEvent("velaKeyboardFrame", payload)
  }

  override fun onDestroy() {
    window.decorView.viewTreeObserver.removeOnGlobalLayoutListener(velaKeyboardLayout)
    velaKeyboardContext = null
    super.onDestroy()
  }

  private var velaMouse: Boolean? = null

  private fun velaUpdatePointer(event: android.view.MotionEvent) {
    val mouse = when {
      event.isFromSource(android.view.InputDevice.SOURCE_MOUSE) -> true
      event.isFromSource(android.view.InputDevice.SOURCE_TOUCHSCREEN) -> false
      else -> return
    }
    if (velaMouse == mouse) return
    val context = reactHost?.currentReactContext ?: return
    velaMouse = mouse
    context.emitDeviceEvent("velaAndroidMouse", mouse)
  }

  override fun dispatchGenericMotionEvent(event: android.view.MotionEvent): Boolean {
    velaUpdatePointer(event)
    return super.dispatchGenericMotionEvent(event)
  }

  override fun dispatchTouchEvent(event: android.view.MotionEvent): Boolean {
    if (event.actionMasked == android.view.MotionEvent.ACTION_DOWN) velaUpdatePointer(event)
    return super.dispatchTouchEvent(event)
  }
`);
}

module.exports = config => withMainActivity(config, mod => {
  if (mod.modResults.language !== 'kt') throw new Error('Display metrics require Kotlin MainActivity');
  mod.modResults.contents = patchDisplayMetrics(mod.modResults.contents);
  return mod;
});
module.exports.patchDisplayMetrics = patchDisplayMetrics;
