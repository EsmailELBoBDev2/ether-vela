import CoreGraphics

func collectionRangeLead(distance: CGFloat, pitch: CGFloat, cardsPerStep: Int, elapsed: Double) -> Int {
    let distanceInCards = distance / max(1, pitch) * CGFloat(cardsPerStep)
    let lookahead = distanceInCards * 0.32 / max(1.0 / 120, elapsed)
    return Int(max(-72, min(72, lookahead)).rounded())
}

func collectionGlideOffset(from origin: CGFloat, through ready: CGFloat, at speed: CGFloat, elapsed: Double) -> CGFloat {
    let remaining = max(0, ready - origin)
    let step = speed * elapsed
    guard step > 0 else { return origin }
    if remaining < 1 { return origin + min(remaining, step) }
    let pace = min(1, remaining / max(1, speed * 0.35))
    return origin + min(remaining, step * pace)
}
