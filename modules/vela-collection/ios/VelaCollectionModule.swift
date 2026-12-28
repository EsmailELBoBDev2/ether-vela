import ExpoModulesCore

public final class VelaCollectionModule: Module {
    public func definition() -> ModuleDefinition {
        Name("VelaCollection")
        View(VelaCollectionView.self) {
            Events("onApplied", "onRange", "onItemFocus", "onItemBlur", "onLanePress", "onItemPress",
                   "onItemLongPress", "onReachEdge", "onCollectionScroll", "onPull")
            Prop("layout") { (view: VelaCollectionView, value: String) in view.layoutPayload = value }
            Prop("patches") { (view: VelaCollectionView, value: String?) in view.patchPayload = value }
            Prop("command") { (view: VelaCollectionView, value: String?) in view.commandPayload = value }
            Prop("diagnostics") { (view: VelaCollectionView, value: Bool) in view.diagnostics = value }
            Prop("pullEnabled") { (view: VelaCollectionView, value: Bool) in view.pullEnabled = value }
            Prop("refreshing") { (view: VelaCollectionView, value: Bool) in view.refreshing = value }
            OnViewDidUpdateProps { (view: VelaCollectionView) in view.submit() }
        }
    }
}
