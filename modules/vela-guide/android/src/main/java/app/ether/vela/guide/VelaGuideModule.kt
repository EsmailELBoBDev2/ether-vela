package app.ether.vela.guide

import android.graphics.drawable.Drawable
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.sharedobjects.SharedRef
import expo.modules.kotlin.modules.ModuleDefinition

class VelaGuideModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelaGuide")

    View(VelaGuideView::class) {
      Events("onWindow", "onProgramme", "onExit", "onDataApplied")
      Prop("lineup") { view: VelaGuideView, json: String -> view.setLineup(json) }
      AsyncFunction("deliverData") { view: VelaGuideView, json: String -> view.setData(json) }
      Prop("command") { view: VelaGuideView, command: Map<String, Any?> -> view.navigate(command) }
      Prop("active") { view: VelaGuideView, active: Boolean -> view.setActive(active) }
      Prop("diagnostics") { view: VelaGuideView, enabled: Boolean -> view.diagnostics = enabled }
    }

    View(VelaGuideTouchView::class) {
      Events("onWindow", "onProgramme", "onFoldProgress", "onDataApplied")
      Prop("lineup") { view: VelaGuideTouchView, json: String -> view.setLineup(json) }
      Prop("data") { view: VelaGuideTouchView, json: String -> view.setData(json) }
      AsyncFunction("deliverData") { view: VelaGuideTouchView, json: String -> view.setData(json) }
      Prop("command") { view: VelaGuideTouchView, command: Map<String, Any?> -> view.navigate(command) }
      Prop("groups") { view: VelaGuideTouchView, json: String -> view.setGroups(json) }
      Prop("selection") { view: VelaGuideTouchView, selection: Map<String, String> -> view.setSelection(selection) }
      Prop("active") { view: VelaGuideTouchView, active: Boolean -> view.setActive(active) }
      Prop("diagnostics") { view: VelaGuideTouchView, enabled: Boolean -> view.diagnostics = enabled }
    }

    View(VelaPagePaintView::class) {
      Prop("paint") { view: VelaPagePaintView, paint: String -> view.setPaint(paint) }
      Prop("image") { view: VelaPagePaintView, image: SharedRef<Drawable>? -> view.artwork = image?.ref }
      OnViewDidUpdateProps { view: VelaPagePaintView -> view.refresh() }
    }

    View(GuideTouchGroupStrip::class) {
      Events("onPick")
      Prop("tabs") { view: GuideTouchGroupStrip, json: String -> view.setTabs(json) }
      Prop("selected") { view: GuideTouchGroupStrip, id: String -> view.setSelected(id) }
    }

  }
}
