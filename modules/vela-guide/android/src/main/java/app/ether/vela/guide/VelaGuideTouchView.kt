package app.ether.vela.guide

import android.content.Context
import android.graphics.Canvas
import android.os.SystemClock
import android.view.Choreographer
import android.view.MotionEvent
import android.view.VelocityTracker
import android.view.ViewConfiguration
import android.widget.OverScroller
import android.widget.PopupMenu
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import kotlin.math.roundToInt

/** The scroll position, gesture ownership and displayed selection live on the UI thread. */
class VelaGuideTouchView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onWindow by EventDispatcher<Map<String, Any?>>()
  private val onProgramme by EventDispatcher<Map<String, Any?>>()
  private val onFoldProgress by EventDispatcher<Map<String, Any?>>()

  private val renderer = GuideCanvas(context).apply { touch = true }
  private val chrome = GuideTouchChrome(context)
  private val g = GuideTouchGeometry()
  private val scroller = OverScroller(context)
  private val config = ViewConfiguration.get(context)
  private val logos = GuideLogos(context, ::requestFrame)
  private val clock = Choreographer.getInstance()
  private val frame = Choreographer.FrameCallback { advance() }
  private val longPress = Runnable(::longPress)
  private val metrics = GuideMetrics()
  private val windowGate = GuideEventGate(100)
  private val lineupDecoder = GuideDecoder(::decodeTouchLineup) { pendingLineup = it; applyPending() }
  private val dataDecoder = GuideDecoder(::decodeTouchData) { pendingData = it; applyPending() }
  private val rows = Retained<GuideRow>()
  private val facts = Retained<GuideTouchFacts>()
  private var lineup = GuideTouchLineup(-1, GuideLineup(emptyList()))
  private var data: GuideTouchData? = null
  private var pendingLineup: GuideTouchLineup? = null
  private var pendingData: GuideTouchData? = null
  private var lineupJson: String? = null
  private var dataJson: String? = null
  private var command: Command? = null
  private var serial = Long.MIN_VALUE
  private var lastWindow: GuideWindow? = null
  private var folded = false
  private var reportedFold = false
  private var foldProgress = 0f
  private var selectedChannel = ""
  private var selectedProgramme = ""
  private var selectedMinute = 0.0
  private var active = true
  private var scheduled = false
  private var drawing = false
  private var resting = true
  private var x = 0.0
  private var y = 0.0
  private var countHeight = 0f
  private var pointer = -1
  private var axis = GuideTouchAxis.Pending
  private var tracker: VelocityTracker? = null
  private var downX = 0f
  private var downY = 0f
  private var downRawX = 0f
  private var downRawY = 0f
  private var lastRawX = 0f
  private var lastRawY = 0f
  private var fromRail = false
  private var held = false
  private var interruptedFling = false
  private var popup: PopupMenu? = null

  var diagnostics = false
  private val density get() = resources.displayMetrics.density
  private val ready get() = active && data != null && width > 0 && height > 0
  private val channels get() = lineup.value.channels
  private val direction get() = if (g.rtl) -1 else 1

  init {
    setWillNotDraw(false)
    isClickable = true
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
  }

  fun setLineup(json: String) {
    lineupJson = json
    if (active && isAttachedToWindow) lineupDecoder.submit(json)
  }

  fun setData(json: String) {
    dataJson = json
    if (active && isAttachedToWindow) dataDecoder.submit(json)
  }

  fun setSelection(value: Map<String, String>?) {
    selectedChannel = value?.get("channel").orEmpty()
    selectedProgramme = value?.get("programme").orEmpty()
    requestFrame()
  }

  fun setActive(value: Boolean) {
    if (active == value) return
    active = value
    importantForAccessibility = if (value) IMPORTANT_FOR_ACCESSIBILITY_YES else IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS
    if (value && isAttachedToWindow) {
      submitLatest()
      lastWindow = null
      requestFrame()
    } else stop()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (active) {
      submitLatest()
      requestFrame()
    }
  }

  override fun onDetachedFromWindow() {
    stop()
    super.onDetachedFromWindow()
  }

  private fun submitLatest() {
    lineupJson?.let(lineupDecoder::submit)
    dataJson?.let(dataDecoder::submit)
  }

  private fun stop() {
    lineupDecoder.cancel()
    dataDecoder.cancel()
    endTouch()
    popup?.dismiss()
    popup = null
    scroller.forceFinished(true)
    removeCallbacks(trailingWindow)
    hasCallbacksCompat = false
    clock.removeFrameCallback(frame)
    scheduled = false
    renderer.clearFocusAndLogos()
    chrome.clear()
    logos.clear()
    metrics.reset()
  }

  private fun applyPending() {
    val next = pendingData ?: return
    val incoming = pendingLineup
    if (next.generation <= (data?.generation ?: -1) || next.lineup < lineup.generation) {
      pendingData = null
      return
    }
    val replacement = incoming?.takeIf { it.generation == next.lineup && it.generation > lineup.generation }
    if (next.lineup != lineup.generation && replacement == null) return
    pendingData = null
    val old = data
    val oldIndex = g.rowAt(y).coerceIn(0, maxOf(0, channels.lastIndex))
    val anchor = channels.getOrNull(oldIndex)?.id
    val inset = y - g.rowTop(oldIndex)
    if (replacement != null) {
      lineup = replacement
      pendingLineup = null
      lastWindow = null
    }
    data = next
    for (row in next.grid.rows) {
      val previous = rows[row.id]
      rows[row.id] = if (!row.loaded && !row.unavailable && previous?.loaded == true && row.intervals.cells.isEmpty())
        previous.copy(favourite = row.favourite, group = row.group, progress = row.progress) else row
    }
    if (old?.list != next.list) facts.clear()
    facts.putAll(next.facts)
    updateGeometry()
    val delta = if (old == null) 0.0 else (old.grid.startsAt - next.grid.startsAt) / 60_000.0
    val target = anchor?.let(lineup.value.index::get) ?: oldIndex
    if (replacement != null || old?.grid?.scale != next.grid.scale || old?.grid?.row != next.grid.row || delta != 0.0) {
      scroller.forceFinished(true)
      move((x / (old?.grid?.scale ?: g.scale) + delta) * g.scale, g.rowTop(target) + inset)
      selectedMinute += delta
    }
    applyCommand()
    requestFrame()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    updateGeometry()
    move(x, y)
    applyCommand()
    requestFrame()
  }

  override fun onRtlPropertiesChanged(layoutDirection: Int) {
    super.onRtlPropertiesChanged(layoutDirection)
    if (isAttachedToWindow) {
      updateGeometry()
      requestFrame()
    }
  }

  private fun updateGeometry() {
    val current = data ?: return
    g.width = width / density
    countHeight = if (current.count.isEmpty()) 0f else 24f * current.fontScale
    g.height = maxOf(0f, height / density - countHeight)
    g.rail = current.grid.rail.coerceIn(0f, g.width)
    g.header = current.grid.ruler.coerceIn(0f, g.height)
    g.row = current.grid.row
    g.footer = current.bottom + if (current.list) 24f else 60f
    g.count = channels.size
    g.minutes = current.grid.minutes
    g.scale = current.grid.scale
    g.list = current.list
    g.rtl = layoutDirection == LAYOUT_DIRECTION_RTL
  }

  fun navigate(raw: Map<String, Any?>) {
    val next = (raw["serial"] as? Number)?.toLong() ?: return
    if (next <= serial) return
    serial = next
    command = Command(raw["channel"] as? String ?: "", (raw["minute"] as? Number)?.toDouble() ?: 0.0,
      (raw["left"] as? Number)?.toDouble(), (raw["startsAt"] as? Number)?.toLong())
    applyCommand()
    requestFrame()
  }

  private fun applyCommand() {
    val next = command ?: return
    val current = data?.grid ?: return
    if (!ready || channels.isEmpty()) return
    val delta = ((next.startsAt ?: current.startsAt) - current.startsAt) / 60_000.0
    val minute = next.minute + delta
    if (g.list || minute in 0.0..<current.minutes) command = null
    val row = lineup.value.index[next.channel]
    val left = (next.left?.plus(delta) ?: (minute - g.timeline / g.scale / 3)) * g.scale
    scroller.forceFinished(true)
    move(left, if (row == null) y else g.rowTop(maxOf(0, row - if (g.list) 0 else 1)))
  }

  private fun move(nextX: Double, nextY: Double) {
    x = nextX.coerceIn(0.0, g.maxX)
    y = nextY.coerceIn(0.0, g.maxY)
    val current = data ?: return
    val next = if (!current.phone) 0f else (y / 48.0).toFloat().coerceIn(0f, 1f)
    val progress = if (current.reduceMotion) if (next >= 1f) 1f else 0f else next
    folded = current.phone && if (folded) y > 2 else y >= 48
    if (progress != foldProgress && isAttachedToWindow) {
      foldProgress = progress
      onFoldProgress(mapOf("progress" to progress))
    }
  }

  private fun requestFrame() {
    if (!active || scheduled || !isAttachedToWindow) return
    scheduled = true
    clock.postFrameCallback(frame)
  }

  private fun advance() {
    scheduled = false
    if (diagnostics) metrics.flush()
    val current = data ?: return
    if (!ready) return
    val moving = scroller.computeScrollOffset()
    if (moving) move(scroller.currX / density.toDouble(), scroller.currY / density.toDouble())
    val first = g.rowAt(y).coerceIn(0, channels.size)
    val last = (g.rowAt(y + g.body) + 1).coerceIn(first, channels.size)
    logos.recycle(channels, lineup.value.index, first, last)
    logos.load(channels, first, last, density, true)
    if (!g.list) {
      val selected = lineup.value.index[selectedChannel] ?: -1
      val row = rows[selectedChannel]
      val cell = row?.intervals?.cells?.firstOrNull { it.id == selectedProgramme }
      val minute = if (cell != null && row != null) cell.start + row.originIn(current.grid.startsAt) else selectedMinute
      renderer.rtl = g.rtl
      renderer.prepare(current.grid, channels, rows, logos, g.width, g.height, density, x, y, selected, minute, cell != null)
    }
    chrome.prepare(current, g, channels, facts, logos, y, density, selectedChannel)
    drawing = true
    invalidate()
    resting = pointer == -1 && scroller.isFinished
    reportWindow(resting)
    if (moving && !scroller.isFinished || diagnostics && metrics.awaitingDraw()) requestFrame()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    if (!drawing) return
    val save = canvas.save()
    canvas.translate(0f, countHeight * density)
    if (g.list) chrome.drawList(canvas) else {
      val grid = canvas.save()
      if (g.rtl) canvas.scale(-1f, 1f, width / 2f, 0f)
      renderer.draw(canvas)
      canvas.restoreToCount(grid)
    }
    canvas.restoreToCount(save)
    chrome.drawControls(canvas, countHeight, countHeight)
    if (diagnostics) metrics.drawn(SystemClock.uptimeMillis(), !resting)
  }

  private fun reportWindow(rest: Boolean) {
    if (!ready || channels.isEmpty()) return
    val window = g.window(x, y)
    if (window == lastWindow && folded == reportedFold) return
    if (!windowGate.take(SystemClock.uptimeMillis(), rest)) {
      if (!hasCallbacksCompat) {
        hasCallbacksCompat = true
        postDelayed(trailingWindow, 100)
      }
      return
    }
    removeCallbacks(trailingWindow)
    hasCallbacksCompat = false
    lastWindow = window
    reportedFold = folded
    onWindow(mapOf("first" to window.first, "last" to window.last, "from" to window.from, "to" to window.to,
      "channel" to channels[window.first].id, "folded" to folded))
  }

  private var hasCallbacksCompat = false
  private val trailingWindow = Runnable { hasCallbacksCompat = false; reportWindow(true) }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (!ready) return false
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        if (systemEdge(event)) return false
        parent?.requestDisallowInterceptTouchEvent(true)
        pointer = event.getPointerId(0)
        downX = event.x / density
        downY = event.y / density
        downRawX = event.rawX
        downRawY = event.rawY
        lastRawX = downRawX
        lastRawY = downRawY
        axis = GuideTouchAxis.Pending
        held = false
        interruptedFling = !scroller.isFinished
        scroller.forceFinished(true)
        fromRail = data?.groupSwipe == true && !g.list && downY >= countHeight + g.header && g.logicalX(downX) < g.rail
        tracker = VelocityTracker.obtain().also { it.addMovement(event) }
        if (!interruptedFling) postDelayed(longPress, ViewConfiguration.getLongPressTimeout().toLong())
        return true
      }
      MotionEvent.ACTION_MOVE -> {
        if (pointer < 0 || event.getPointerId(0) != pointer) return true
        tracker?.addMovement(event)
        if (axis == GuideTouchAxis.Pending) {
          axis = guideTouchAxis(direction * (event.rawX - downRawX), event.rawY - downRawY,
            config.scaledTouchSlop.toFloat(), fromRail, g.list)
          if (axis != GuideTouchAxis.Pending) removeCallbacks(longPress)
        }
        if (!held) when (axis) {
          GuideTouchAxis.Horizontal -> { move(x - direction * (event.rawX - lastRawX) / density, y); lastRawX = event.rawX }
          GuideTouchAxis.Vertical -> { move(x, y - (event.rawY - lastRawY) / density); lastRawY = event.rawY }
          else -> Unit
        }
        requestFrame()
        return true
      }
      MotionEvent.ACTION_UP -> {
        if (pointer < 0) return true
        tracker?.addMovement(event)
        tracker?.computeCurrentVelocity(1000, config.scaledMaximumFlingVelocity.toFloat())
        if (!held) when (axis) {
          GuideTouchAxis.Pending -> if (!interruptedFling) {
            if (diagnostics) metrics.key(event.eventTime)
            tap(event.x / density, event.y / density)
          }
          GuideTouchAxis.Groups -> {
            val travel = direction * (event.rawX - downRawX) / density
            val speed = direction * (tracker?.getXVelocity(pointer) ?: 0f) / density
            if (guideTouchGroupsOpen(travel, speed, minOf(420f, maxOf(48f, g.width - 56)))) action("groups")
          }
          else -> fling()
        }
        endTouch()
        requestFrame()
        return true
      }
      MotionEvent.ACTION_CANCEL, MotionEvent.ACTION_POINTER_DOWN -> {
        endTouch()
        requestFrame()
        return true
      }
    }
    return pointer >= 0
  }

  private fun systemEdge(event: MotionEvent): Boolean {
    if (android.os.Build.VERSION.SDK_INT < 29) return false
    val insets = rootWindowInsets?.systemGestureInsets ?: return false
    val decor = rootView
    val left = event.rawX
    return left < insets.left || left >= decor.width - insets.right
  }

  private fun fling() {
    if (data?.reduceMotion == true) return
    val vx = if (axis == GuideTouchAxis.Horizontal) -direction * (tracker?.getXVelocity(pointer) ?: 0f) else 0f
    val vy = if (axis == GuideTouchAxis.Vertical) -(tracker?.getYVelocity(pointer) ?: 0f) else 0f
    if (maxOf(kotlin.math.abs(vx), kotlin.math.abs(vy)) < config.scaledMinimumFlingVelocity) return
    scroller.fling((x * density).roundToInt(), (y * density).roundToInt(), vx.roundToInt(), vy.roundToInt(),
      0, (g.maxX * density).roundToInt(), 0, (g.maxY * density).roundToInt())
  }

  private fun endTouch() {
    removeCallbacks(longPress)
    tracker?.recycle()
    tracker = null
    if (pointer >= 0) parent?.requestDisallowInterceptTouchEvent(false)
    pointer = -1
  }

  private fun hit(px: Float, py: Float): Hit? {
    val current = data?.grid ?: return null
    val contentY = py - countHeight - g.header + y
    if (py < countHeight + g.header || px !in 0f..g.width) return null
    val index = g.rowAt(contentY)
    val channel = channels.getOrNull(index) ?: return null
    if (g.list || g.logicalX(px) < g.rail) return Hit(channel.id, current.now, current.startsAt)
    val within = contentY - g.rowTop(index)
    if (within < 5 || within >= g.row - 6) return null
    val row = rows[channel.id] ?: return null
    val minute = g.minute(px, x)
    val relative = minute - row.originIn(current.startsAt)
    val cell = row.intervals.cells.getOrNull(row.intervals.at(relative))
    if (cell == null && !row.unavailable && (!row.loaded || row.listed)) return null
    return Hit(channel.id, minute, current.startsAt, cell)
  }

  private fun tap(px: Float, py: Float) {
    if (chrome.top.contains(px, py - countHeight)) goToTop() else hit(px, py)?.let(::activate)
  }

  private fun goToTop() {
    val current = data ?: return
    command = null
    scroller.forceFinished(true)
    if (g.list && !current.reduceMotion) {
      scroller.startScroll(0, (y * density).roundToInt(), 0, -(y * density).roundToInt(), 220)
    } else move(maxOf(0.0, current.grid.now * g.scale - g.timeline / 3), 0.0)
    if (!g.list) action("top")
    requestFrame()
  }

  private fun activate(hit: Hit) {
    command = null
    selectedChannel = hit.channel
    selectedProgramme = hit.cell?.id.orEmpty()
    selectedMinute = hit.minute
    send(hit, true, if (hit.cell == null) "watch" else null)
    requestFrame()
  }

  private fun longPress() {
    if (pointer < 0 || axis != GuideTouchAxis.Pending) return
    val hit = hit(downX, downY) ?: return
    val current = data ?: return
    held = true
    performHapticFeedback(android.view.HapticFeedbackConstants.LONG_PRESS)
    val menu = PopupMenu(context, this, if (g.rtl) android.view.Gravity.RIGHT else android.view.Gravity.LEFT)
    if (hit.cell != null) menu.menu.add(0, 1, 0, current.details)
    menu.menu.add(0, 2, 1, current.grid.style.watch)
    menu.setOnMenuItemClickListener {
      if (it.itemId == 1) {
        selectedChannel = hit.channel
        selectedProgramme = hit.cell?.id.orEmpty()
        selectedMinute = hit.minute
        send(hit, false, "details")
        requestFrame()
      } else send(hit, true, "watch")
      true
    }
    menu.setOnDismissListener { popup = null }
    popup = menu
    menu.show()
  }

  private fun send(hit: Hit, press: Boolean, action: String?) {
    onProgramme(mapOf("channel" to hit.channel, "minute" to hit.minute, "startsAt" to hit.startsAt,
      "id" to hit.cell?.id.orEmpty(), "press" to press, "action" to action))
  }

  private fun action(action: String) {
    onProgramme(mapOf("channel" to "", "minute" to 0, "press" to false, "action" to action))
  }

  private data class Hit(val channel: String, val minute: Double, val startsAt: Long, val cell: GuideCell? = null)
  private data class Command(val channel: String, val minute: Double, val left: Double?, val startsAt: Long?)
  private class Retained<T> : LinkedHashMap<String, T>(256, 0.75f, true) {
    override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, T>?) = size > 256
  }
}
