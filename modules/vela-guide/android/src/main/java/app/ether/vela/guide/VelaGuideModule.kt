package app.ether.vela.guide

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VelaGuideModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelaGuide")

    View(VelaGuideView::class) {
      Events("onWindow", "onProgramme", "onExit")
      Prop("lineup") { view: VelaGuideView, json: String -> view.setLineup(json) }
      Prop("data") { view: VelaGuideView, json: String -> view.setData(json) }
      Prop("command") { view: VelaGuideView, command: Map<String, Any?> -> view.navigate(command) }
      Prop("active") { view: VelaGuideView, active: Boolean -> view.setActive(active) }
      Prop("diagnostics") { view: VelaGuideView, enabled: Boolean -> view.diagnostics = enabled }
    }
  }
}
