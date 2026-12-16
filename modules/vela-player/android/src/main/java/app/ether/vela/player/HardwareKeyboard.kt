package app.ether.vela.player

/** Some TV remotes expose an internal alphabetic input device. Only count an external keyboard. */
internal fun isHardwareKeyboard(
  virtual: Boolean,
  alphabetic: Boolean,
  external: Boolean?,
  hasHardwareId: Boolean,
  directional: Boolean,
): Boolean = !virtual && alphabetic && (external ?: (hasHardwareId && !directional))
