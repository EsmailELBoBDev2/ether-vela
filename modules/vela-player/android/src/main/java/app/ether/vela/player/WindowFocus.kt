package app.ether.vela.player

import android.view.View
import android.view.ViewGroup

internal object WindowFocus {
  private fun contains(scope: View, view: View): Boolean {
    var current: View? = view
    while (current != null) {
      if (current === scope) return true
      val parent = current.parent as? ViewGroup ?: return false
      // Clipped children can still have a parent reference during removal.
      if (parent.indexOfChild(current) < 0) return false
      current = parent
    }
    return false
  }

  private fun available(view: View, root: View): Boolean =
    view.isAttachedToWindow && view.isShown && contains(root, view)

  private fun eligible(view: View, root: View): Boolean {
    if (!available(view, root)) return false
    var current: View? = view
    while (current != null) {
      if (current.importantForAccessibility == View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS) return false
      if (current === root) return true
      current = current.parent as? View
    }
    return false
  }

  fun recover(scope: View, preferred: View?) {
    val root = scope.rootView
    if (!scope.hasWindowFocus() || !eligible(scope, root)) return
    fun hasFocus() = root.findFocus()?.let { it.isFocusable && available(it, root) } == true
    if (hasFocus()) return
    if (preferred != null && contains(scope, preferred) && eligible(preferred, root)) {
      preferred.requestFocus()
      if (hasFocus()) return
    }
    // The boundary's native guide can enter its remembered child. If that child has
    // since become hidden or detached, try the focusable controls still in the route.
    if (scope is ViewGroup) scope.requestFocus()
    if (hasFocus()) return
    for (target in scope.getFocusables(View.FOCUS_FORWARD)) {
      if (target !== scope && eligible(target, root) && target.requestFocus() && hasFocus()) return
    }
  }

  /** Move focus outside a player that is about to remove its native picture. */
  fun relinquish(player: View) {
    if (!player.hasFocus() || !player.hasWindowFocus()) return
    val root = player.rootView
    val old = root.findFocus() ?: return
    if (!contains(player, old)) return
    for (target in root.getFocusables(View.FOCUS_FORWARD)) {
      if (target === root || contains(player, target) || !eligible(target, root)) continue
      if (!target.requestFocus()) continue
      val focused = root.findFocus()
      if (focused != null && !contains(player, focused) && eligible(focused, root)) return
    }
  }
}
