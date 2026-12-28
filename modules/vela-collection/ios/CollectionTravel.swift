import CoreGraphics

func collectionRangeLead(distance: CGFloat, pitch: CGFloat, cardsPerStep: Int, elapsed: Double) -> Int {
    let distanceInCards = distance / max(1, pitch) * CGFloat(cardsPerStep)
    let lookahead = distanceInCards * 0.32 / max(1.0 / 120, elapsed)
    return Int(max(-72, min(72, lookahead)).rounded())
}
