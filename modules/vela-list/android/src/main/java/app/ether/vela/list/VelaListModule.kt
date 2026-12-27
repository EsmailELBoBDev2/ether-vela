package app.ether.vela.list

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class VelaListModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelaList")
    View(VelaListView::class) {
      Events("onPick", "onRowFocus", "onRowMenu", "onClose", "onWindow")
      Prop("data") { view: VelaListView, json: String -> view.receive(json) }
      Prop("palette") { view: VelaListView, json: String -> view.setPalette(json) }
      Prop("selected") { view: VelaListView, value: String -> view.selectedId = value }
      Prop("autoFocus") { view: VelaListView, value: Boolean -> view.autoFocus = value }
      Prop("trap") { view: VelaListView, value: Boolean -> view.trap = value }
      Prop("active") { view: VelaListView, value: Boolean -> view.active = value }
      Prop("still") { view: VelaListView, value: Boolean -> view.still = value }
      Prop("rtl") { view: VelaListView, value: Boolean -> view.rtl = value }
      Prop("fontScale") { view: VelaListView, value: Double -> view.fontScale = value.toFloat() }
      Prop("bottomPadding") { view: VelaListView, value: Double -> view.bottomPadding = value.toFloat() }
      Prop("toTop") { view: VelaListView, value: Int -> view.toTop(value) }
      Prop("diagnostics") { view: VelaListView, value: Boolean -> view.diagnostics = value }
      Prop("dismissible") { view: VelaListView, value: Boolean -> view.dismissible = value }
      Prop("hasRowMenu") { view: VelaListView, value: Boolean -> view.hasRowMenu = value }
      OnViewDidUpdateProps { view: VelaListView -> view.applyProps() }
    }
  }
}
