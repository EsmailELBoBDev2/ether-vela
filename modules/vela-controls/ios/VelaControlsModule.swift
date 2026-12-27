import ExpoModulesCore

public final class VelaControlsModule: Module {
    public func definition() -> ModuleDefinition {
        Name("VelaControls")
        View(NativePlayerControls.self) {
            Events("onTimelineFocus", "onPreview", "onCommit")
            Prop("payload") { (view: NativePlayerControls, value: String) in view.submit(value) }
            Prop("enabled") { (view: NativePlayerControls, value: Bool) in view.setControlsEnabled(value) }
            Prop("preferred") { (view: NativePlayerControls, value: Bool) in view.preferTimeline(value) }
            Prop("preview") { (view: NativePlayerControls, value: String) in view.submitPreview(value) }
            Prop("diagnostics") { (view: NativePlayerControls, value: Bool) in view.diagnostics = value }
        }
        View(NativeControlsLayer.self) {
            Events("onControlMove")
            Prop("shown") { (view: NativeControlsLayer, value: Bool) in view.show(value) }
            Prop("armed") { (view: NativeControlsLayer, value: Bool) in view.armed = value }
            Prop("still") { (view: NativeControlsLayer, value: Bool) in view.still = value }
            Prop("diagnostics") { (view: NativeControlsLayer, value: Bool) in view.diagnostics = value }
        }
        View(NativeControlsButton.self) {
            Events("onControlFocus", "onControlPress")
            Prop("payload") { (view: NativeControlsButton, value: String) in view.submit(value) }
            Prop("preferred") { (view: NativeControlsButton, value: Bool) in view.prefer(value) }
            Prop("diagnostics") { (view: NativeControlsButton, value: Bool) in view.diagnostics = value }
            AsyncFunction("focusControl") { (view: NativeControlsButton) in view.focusControl() }
        }
    }
}
