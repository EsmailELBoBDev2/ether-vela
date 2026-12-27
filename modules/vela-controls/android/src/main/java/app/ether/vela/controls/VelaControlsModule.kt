package app.ether.vela.controls

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VelaControlsModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelaControls")
    View(NativePlayerControls::class) {
      Events("onTimelineFocus")
      Prop("payload") { view: NativePlayerControls, value: String -> view.submit(value) }
      Prop("enabled") { view: NativePlayerControls, value: Boolean -> view.setControlsEnabled(value) }
      Prop("preferred") { view: NativePlayerControls, value: Boolean -> view.preferTimeline(value) }
      Prop("diagnostics") { view: NativePlayerControls, value: Boolean -> view.diagnostics = value }
      Prop("nextUp") { view: NativePlayerControls, value: Int? -> view.nextFocusUpId = value ?: -1 }
    }
  }
}
