// Applied in the TV activity's existing global focus listener. The marked React focus target and
// ring share a native parent subtree. The application supplies the ring and all of its paint.
module.exports = `
  private class VelaOutlineBinding(target: android.view.View) {
    val target = java.lang.ref.WeakReference(target)
    var paint: String? = null
    var opacities: Pair<Float, Float>? = null
  }
  private val velaOutlines = java.util.WeakHashMap<android.view.View, VelaOutlineBinding>()

  private fun velaFocusOutlineTarget(view: android.view.View?): android.view.View? {
    val id = view?.getTag(com.facebook.react.R.id.view_tag_native_id)
    return if (id == "vela-focus-outline-target") view else null
  }

  private fun velaApplyOutline(view: android.view.View, binding: VelaOutlineBinding, focused: Boolean): Boolean {
    val paint = view.getTag(com.facebook.react.R.id.view_tag_native_id) as? String
    if (paint != binding.paint) {
      if (paint?.startsWith("vela-focus-outline:") != true) return false
      val values = paint.split(':')
      val blurred = values.getOrNull(1)?.toFloatOrNull() ?: return false
      val selected = values.getOrNull(2)?.toFloatOrNull() ?: return false
      binding.opacities = blurred to selected
      binding.paint = paint
    }
    val opacities = binding.opacities ?: return false
    val opacity = if (focused) opacities.second else opacities.first
    if (view.alpha != opacity) view.alpha = opacity
    return true
  }

  private fun velaBindOutlines(view: android.view.View, target: android.view.View, focused: Boolean) {
    val id = view.getTag(com.facebook.react.R.id.view_tag_native_id) as? String
    if (id?.startsWith("vela-focus-outline:") == true) {
      val binding = velaOutlines[view]?.takeIf { it.target.get() === target }
        ?: VelaOutlineBinding(target).also { velaOutlines[view] = it }
      velaApplyOutline(view, binding, focused)
      return
    }
    if (view !is android.view.ViewGroup) return
    for (i in 0 until view.childCount) {
      velaBindOutlines(view.getChildAt(i), target, focused)
    }
  }

  private fun velaHandoffOutline(view: android.view.View?, focused: Boolean) {
    val target = velaFocusOutlineTarget(view) ?: return
    val frame = target.parent as? android.view.View ?: return
    velaBindOutlines(frame, target, focused)
  }

  // Once React supplies the same opacity this is a no-op. Keep weak bindings for previous
  // targets so a queued React focus event cannot repaint a card that has already lost focus.
  private fun velaFinishOutlineHandoffs(): Boolean {
    if (velaOutlines.isEmpty()) return true
    val outlines = velaOutlines.entries.iterator()
    while (outlines.hasNext()) {
      val (view, binding) = outlines.next()
      val target = binding.target.get()
      if (target == null || !view.isAttachedToWindow || !target.isAttachedToWindow ||
        !velaApplyOutline(view, binding, target.isFocused)) outlines.remove()
    }
    return true
  }
`;
