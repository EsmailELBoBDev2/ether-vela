// The scroll container opts in with a neighbour count supplied by the skin. Use RN's logical
// child list to expose the clipped destinations before Android runs its normal focus search.
module.exports = `
  private val velaClippedChildren = com.facebook.react.views.view.ReactViewManager()

  private fun velaExposeFocusNeighbours(focused: android.view.View?, direction: Int) {
    if (focused == null) return
    val horizontal = direction == android.view.View.FOCUS_RIGHT || direction == android.view.View.FOCUS_LEFT
    val scroll = velaScrollAround(focused, if (horizontal) android.view.View.FOCUS_RIGHT else android.view.View.FOCUS_DOWN)
      as? android.view.ViewGroup ?: return
    val clipping = scroll as? com.facebook.react.uimanager.ReactClippingViewGroup ?: return
    val marker = scroll.getTag(com.facebook.react.R.id.view_tag_native_id) as? String ?: return
    val prefix = "vela-focus-clip:"
    if (!marker.startsWith(prefix) || !clipping.removeClippedSubviews) return
    val neighbours = marker.substring(prefix.length).toIntOrNull()?.takeIf { it > 0 } ?: return
    val root = scroll.getChildAt(0) ?: return
    var child: android.view.View = focused
    var content: com.facebook.react.views.view.ReactViewGroup
    while (true) {
      val parent = child.parent as? android.view.View ?: return
      if (parent === scroll) return
      if (parent is com.facebook.react.views.view.ReactViewGroup && parent.removeClippedSubviews
        && (horizontal || parent === root)) {
        content = parent
        break
      }
      child = parent
    }
    val count = velaClippedChildren.getChildCount(content)
    val index = (0 until count).firstOrNull { velaClippedChildren.getChildAt(content, it) === child } ?: return
    val retain = mutableSetOf<Int>()
    var needsAttachment = false
    for (step in intArrayOf(-1, 1)) {
      var remaining = neighbours
      var slot = index + step
      while (remaining > 0 && slot in 0 until count) {
        val candidate = velaClippedChildren.getChildAt(content, slot) ?: break
        val id = candidate.getTag(com.facebook.react.R.id.view_tag_native_id) as? String
        // The lazy spacer marks where the next items will mount.
        val spacer = id?.startsWith(if (horizontal) "vela-lazy-rest-x:" else "vela-lazy-rest-y:") == true
        if (spacer || candidate.hasFocusable()) {
          retain.add(candidate.id)
          needsAttachment = needsAttachment || candidate.parent == null
          remaining--
        }
        slot += step
      }
    }
    if (needsAttachment) clipping.updateClippingRect(retain)
  }
`;
