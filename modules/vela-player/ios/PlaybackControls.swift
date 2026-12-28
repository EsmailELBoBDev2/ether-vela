import UIKit

/// A control which can accept the existing scoped tvOS focus hand-off.
@MainActor
public protocol PlaybackControlsFocusTarget: AnyObject {
    func requestPlaybackFocus()
}

/// UI-thread playback access for the controls, scoped to the watch and its source.
@MainActor
public enum PlaybackControls {
    public struct Clock {
        public let position: Double
        public let duration: Double
        public let bufferStart: Double
        public let bufferEnd: Double
        public let liveStart: Double
        public let liveEdge: Double
        public let running: Bool
        public let speed: Double
    }

    static let views = NSHashTable<VelaPlayerView>.weakObjects()

    public static func read(session: String, source: Int) -> Clock? {
        let iterator = views.objectEnumerator()
        while let view = iterator.nextObject() as? VelaPlayerView {
            if let clock = view.readControls(session: session, source: source) { return clock }
        }
        return nil
    }

    @discardableResult
    public static func perform(session: String, source: Int, action: String, seconds: Double = 0) -> Bool {
        let iterator = views.objectEnumerator()
        while let view = iterator.nextObject() as? VelaPlayerView {
            if view.performControls(session: session, source: source, action: action, seconds: seconds) { return true }
        }
        return false
    }
}
