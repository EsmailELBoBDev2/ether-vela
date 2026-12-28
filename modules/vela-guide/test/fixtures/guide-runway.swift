import Foundation

@main
struct GuideRunwayProbe {
    static func main() {
        let drawing: [String: Any] = ["originX": 0, "cells": [
            ["x": 2, "width": 56], ["x": 62, "width": 26],
            ["x": 92, "width": 56], ["x": 212, "width": 56],
        ]]
        let spans = GuideLoadedSpans(drawing)
        precondition(spans.edge(at: 54, forward: true) == 90, "Reserve the last known cell before a gap")
        precondition(spans.edge(at: 102, forward: false) == 60, "Reserve the first known cell behind the viewport")
        precondition(spans.edge(at: 180, forward: true) == nil, "Do not bridge an unknown interval")
        precondition(spans.intersects(55, 65))
        precondition(!spans.intersects(160, 200))
        precondition(GuideLoadedSpans([:]).edge(at: 0, forward: true) == nil)
        let shifted = spans.shifted(by: 1440)
        precondition(shifted.edge(at: 1494, forward: true) == 1530)
        precondition(shifted.edge(at: 1620, forward: true) == nil)
        precondition(!shifted.intersects(55, 65))

        var waiting = GuideRunwayWait()
        precondition(!waiting.mayPass(edge: 90, now: 0))
        precondition(!waiting.mayPass(edge: 90.5, now: 0.59), "Subpixel changes do not move the loaded edge")
        precondition(!waiting.mayPass(edge: 150, now: 0.60), "Give new listings time to extend the runway")
        precondition(!waiting.mayPass(edge: 150, now: 1.19))
        precondition(waiting.mayPass(edge: 150, now: 1.21), "A dead server must not stop navigation indefinitely")
        waiting.reset()
        precondition(!waiting.mayPass(edge: nil, now: 2))
        precondition(waiting.mayPass(edge: nil, now: 2.61))
    }
}
