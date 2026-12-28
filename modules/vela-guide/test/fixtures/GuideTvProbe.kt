package app.ether.vela.guide

private data class Sample(override val start: Double, override val end: Double, val title: String) : GuideInterval

fun main() {
  val join = GuideLineupDelivery<String, String>()
  join.frame(2, "new group rows")
  check(join.take() == null)
  join.lineup(1, "old group")
  check(join.take() == null)
  join.lineup(2, "new group")
  check(join.take() == ("new group" to "new group rows"))
  join.frame(1, "late old rows")
  check(join.take() == null)
  join.frame(2, "more new rows")
  check(join.take() == (null to "more new rows"))

  val delivery = GuideRowDelivery()
  val available = setOf("cached", "replaced")
  val apply = GuideRowDelivery.Decision.Apply
  check(delivery.accept(1, GuideRowDelta(0, emptyMap()), available.toList(), available::contains) == apply)
  check(delivery.accept(3, GuideRowDelta(1, mapOf("cached" to 1)), listOf("replaced"), available::contains) == apply)
  check(delivery.accept(2, GuideRowDelta(1, mapOf("cached" to 1)), emptyList(), available::contains) == GuideRowDelivery.Decision.Skip)
  check(delivery.accept(4, GuideRowDelta(2, mapOf("replaced" to 2)), emptyList(), available::contains) == GuideRowDelivery.Decision.Full)
  check(delivery.accept(5, GuideRowDelta(3, mapOf("cached" to 1)), emptyList()) { false } == GuideRowDelivery.Decision.Full)
  check(delivery.accept(6, GuideRowDelta(0, emptyMap()), available.toList(), available::contains) == apply)
  check(delivery.accept(7, GuideRowDelta(6, mapOf("cached" to 6, "replaced" to 6)), emptyList(), available::contains) == apply)
  val previous = GuideIntervals(listOf(Sample(0.0, 40.0, "previous"), Sample(40.0, 60.0, "stale")))
  val replacement = GuideIntervals(listOf(Sample(40.0, 80.0, "corrected"), Sample(90.0, 110.0, "new")))
  val merged = mergeGuideIntervals(previous, replacement)
  check(merged.cells.map { it.title } == listOf("previous", "corrected", "new"))
  check(mergeGuideIntervals(merged, GuideIntervals(emptyList())) === merged)
  check(merged.at(85.0) == -1)

  val coverage = listOf(GuideTimeRange(0.0, 180.0), GuideTimeRange(180.0, 360.0), GuideTimeRange(540.0, 720.0))
  check(guideTimeRunway(130.0, 1.0, coverage) == 230.0)
  check(guideTimeRunway(240.0, -1.0, coverage) == 240.0)
  check(guideTimeRunway(400.0, 1.0, coverage) == 0.0)
  check(guidePaintCoverage(360.0, 540.0, coverage) == null)
  check(guidePaintCoverage(350.0, 450.0, coverage) == GuideTimeRange(350.0, 360.0))
  check(guidePaintCoverage(460.0, 550.0, coverage) == GuideTimeRange(540.0, 550.0))
  check(guidePaintCoverage(360.0, 540.0, null) == GuideTimeRange(360.0, 540.0))
  val speed = guideTravelSpeed(50)
  check(speed == 120.0)
  check(guideTravelSpeed(90) < speed)
  var minute = 60.0
  repeat(60) { minute = guideTravelMinute(minute, speed, 1.0 / 60, 1440.0) }
  check(kotlin.math.abs(minute - 180.0) < 0.0001)
  check(guideTravelMinute(3.0, -speed, 1.0, 1440.0) == 0.0)
  check(guideTravelMinute(1430.0, speed, 1.0, 1440.0) in 1439.0..<1440.0)
}
