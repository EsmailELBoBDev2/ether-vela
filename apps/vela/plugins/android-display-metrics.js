// React Native's process-wide text metrics must use the same display as the activity's layout.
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
  return source.replace(onCreate, (line, indent) => `${line}\n${indent}${METRICS}`)
    .replace(activity, `${activity}
${marker}
  override fun onConfigurationChanged(newConfig: android.content.res.Configuration) {
    super.onConfigurationChanged(newConfig)
    ${METRICS}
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
