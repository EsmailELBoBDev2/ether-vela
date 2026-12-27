import ExpoModulesCore

public final class VelaControlsModule: Module {
    public func definition() -> ModuleDefinition {
        Name("VelaControls")
        View(NativePlayerControls.self) {
            Events("onTimelineFocus")
            Prop("payload") { (view: NativePlayerControls, value: String) in view.submit(value) }
            Prop("enabled") { (view: NativePlayerControls, value: Bool) in view.setControlsEnabled(value) }
            Prop("preferred") { (view: NativePlayerControls, value: Bool) in view.preferTimeline(value) }
            Prop("diagnostics") { (view: NativePlayerControls, value: Bool) in view.diagnostics = value }
        }
    }
}
