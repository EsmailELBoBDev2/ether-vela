package app.ether.vela.controls

import android.content.Context
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Typeface
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import app.ether.vela.player.PlaybackControls
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.util.concurrent.Executors
import kotlin.math.abs

internal class NativePlayerControls(context: Context, appContext: AppContext) : ExpoView(context, appContext), PlaybackControls.KeyOwner {
  private val onTimelineFocus by EventDispatcher<Map<String, Boolean>>()
  private val main = Handler(Looper.getMainLooper())
  private val clock = PlaybackControls.Clock()
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG)
  private val text = Paint(Paint.ANTI_ALIAS_FLAG)
  private val density = resources.displayMetrics.density
  private var model: ControlsModel? = null
  private var request = 0
  private var active = false
  private var preferred = false
  private var available = false
  private var target = Double.NaN
  private var grabbed = false
  private var dragging = false
  private var lastStep = 0L
  private var lastPositionSecond = -1L
  private var lastDurationSecond = -1L
  private var positionText = ""
  private var durationText = ""
  private var durationWidth = 0f
  private var baseline = 0f
  private var frameStart = 0L
  private var firstKey = -1L
  private var frameCount = 0
  private var worstFrame = 0L
  private var lastFrame = 0L
  var diagnostics = false

  private val tick = object : Runnable {
    override fun run() {
      if (!active || !isAttachedToWindow) return
      refresh()
      main.postDelayed(this, 100)
    }
  }
  private val rest = Runnable { if (!grabbed && !dragging) commit() }

  init {
    setWillNotDraw(false)
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    setTag(com.facebook.react.R.id.react_test_id, "player-scrubber")
  }

  fun submit(payload: String) {
    val submitted = ++request
    decoder.execute {
      val next = runCatching { ControlsModel.decode(payload) }.getOrNull() ?: return@execute
      main.post {
        if (request != submitted || next.generation <= (model?.generation ?: -1)) return@post
        val previous = model
        if (previous?.session != next.session || previous.source != next.source) cancel()
        model = next
        contentDescription = next.label
        text.typeface = if (next.font.isEmpty()) Typeface.DEFAULT else Typeface.create(next.font, Typeface.NORMAL)
        text.textSize = next.fontSize * resources.displayMetrics.scaledDensity
        baseline = -text.ascent()
        lastDurationSecond = -1
        refresh()
        claimFocus()
      }
    }
  }

  fun setControlsEnabled(enabled: Boolean) {
    if (active == enabled) return
    active = enabled
    isFocusable = enabled
    if (!enabled) {
      cancel()
      clearFocus()
    }
    schedule()
    claimFocus()
  }

  fun preferTimeline(value: Boolean) {
    if (preferred == value) return
    preferred = value
    claimFocus()
  }

  private fun claimFocus() {
    if (active && preferred && model != null && isAttachedToWindow) requestFocus()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    schedule()
    claimFocus()
  }

  override fun onDetachedFromWindow() {
    main.removeCallbacks(tick)
    cancel()
    super.onDetachedFromWindow()
  }

  private fun schedule() {
    main.removeCallbacks(tick)
    if (active && isAttachedToWindow) main.post(tick)
  }

  private fun refresh() {
    val data = model ?: return
    available = PlaybackControls.read(data.session, data.source, clock)
    val position = shown().toLong()
    val duration = clock.duration.toLong()
    if (position != lastPositionSecond) {
      lastPositionSecond = position
      positionText = time(position)
    }
    if (duration != lastDurationSecond) {
      lastDurationSecond = duration
      durationText = time(duration)
      durationWidth = text.measureText(durationText)
    }
    invalidate()
  }

  private fun shown(): Double = if (target.isFinite()) target else clock.position

  private fun endpoint(seconds: Double): Float {
    val fraction = if (clock.duration > 0) (seconds / clock.duration).coerceIn(0.0, 1.0) else 0.0
    return (width * if (layoutDirection == LAYOUT_DIRECTION_RTL) 1.0 - fraction else fraction).toFloat()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val data = model ?: return
    if (!active || !available) return
    val center = data.trackHeight * density / 2
    val half = (if (isFocused || target.isFinite()) 3 else 2) * density
    paint.color = data.track
    canvas.drawRoundRect(0f, center - half, width.toFloat(), center + half, half, half, paint)
    paint.color = data.strong
    val start = endpoint(clock.bufferStart)
    val end = endpoint(clock.bufferEnd)
    canvas.drawRect(minOf(start, end), center - half, maxOf(start, end), center + half, paint)
    paint.color = if (isFocused || target.isFinite()) data.accent else data.ink
    val origin = endpoint(0.0)
    val head = endpoint(shown())
    canvas.drawRect(minOf(origin, head), center - half, maxOf(origin, head), center + half, paint)
    paint.color = data.page
    for (mark in data.marks) {
      val x = endpoint(mark)
      canvas.drawRect(x, center - half, x + density, center + half, paint)
    }
    paint.color = data.ink
    canvas.drawCircle(head, center, data.thumbRadius * density, paint)
    text.color = data.secondary
    val y = data.trackHeight * density + baseline
    val rtl = layoutDirection == LAYOUT_DIRECTION_RTL
    canvas.drawText(positionText, if (rtl) width - text.measureText(positionText) else 0f, y, text)
    canvas.drawText(durationText, if (rtl) 0f else width - durationWidth, y, text)
    if (diagnostics) recordFrame()
  }

  override fun onFocusChanged(focused: Boolean, direction: Int, previouslyFocusedRect: android.graphics.Rect?) {
    super.onFocusChanged(focused, direction, previouslyFocusedRect)
    if (!focused) {
      if (grabbed) cancel() else if (target.isFinite()) commit()
    }
    onTimelineFocus(mapOf("focused" to focused))
    invalidate()
  }

  override fun dispatchKeyEvent(event: KeyEvent): Boolean {
    if (!active) return super.dispatchKeyEvent(event)
    val direction = when (event.keyCode) {
      KeyEvent.KEYCODE_DPAD_LEFT -> -1
      KeyEvent.KEYCODE_DPAD_RIGHT -> 1
      else -> 0
    }
    if (direction != 0) {
      if (event.action == KeyEvent.ACTION_DOWN && !event.isCanceled &&
        (event.repeatCount == 0 || event.eventTime - lastStep >= 150)) {
        lastStep = event.eventTime
        if (diagnostics) firstKey = event.eventTime
        step(if (layoutDirection == LAYOUT_DIRECTION_RTL) -direction else direction, event.eventTime - event.downTime)
      }
      return true
    }
    when (event.keyCode) {
      KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
        if (event.action == KeyEvent.ACTION_UP && !event.isCanceled) {
          if (diagnostics) firstKey = event.eventTime
          if (target.isFinite()) commit() else {
            grabbed = true
            target = clock.position
            refresh()
          }
        }
        return true
      }
      KeyEvent.KEYCODE_BACK -> if (target.isFinite()) {
        if (event.action == KeyEvent.ACTION_UP) { if (grabbed) cancel() else commit(); refresh() }
        return true
      }
    }
    return super.dispatchKeyEvent(event)
  }

  private fun step(direction: Int, held: Long) {
    val data = model ?: return
    val multiplier = minOf(10, 1 + held / 500).toDouble()
    val delta = if (direction < 0) -data.back else data.forward
    target = (shown() + delta * multiplier).coerceIn(0.0, clock.duration)
    main.removeCallbacks(rest)
    if (!grabbed) main.postDelayed(rest, 650)
    refresh()
  }

  override fun onTouchEvent(event: MotionEvent): Boolean {
    if (!active || !available || width == 0 || clock.duration <= 0) return super.onTouchEvent(event)
    when (event.actionMasked) {
      MotionEvent.ACTION_DOWN -> {
        dragging = true
        parent?.requestDisallowInterceptTouchEvent(true)
      }
      MotionEvent.ACTION_CANCEL -> { cancel(); refresh(); return true }
      MotionEvent.ACTION_MOVE, MotionEvent.ACTION_UP -> if (!dragging) return false
      else -> return false
    }
    val ratio = (event.x / width).coerceIn(0f, 1f)
    target = clock.duration * if (layoutDirection == LAYOUT_DIRECTION_RTL) 1f - ratio else ratio
    if (event.actionMasked == MotionEvent.ACTION_UP) commit() else refresh()
    return true
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    info.className = "android.widget.SeekBar"
    info.rangeInfo = AccessibilityNodeInfo.RangeInfo.obtain(AccessibilityNodeInfo.RangeInfo.RANGE_TYPE_FLOAT,
      0f, clock.duration.toFloat(), shown().coerceIn(0.0, clock.duration).toFloat())
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_FORWARD)
    info.addAction(AccessibilityNodeInfo.AccessibilityAction.ACTION_SCROLL_BACKWARD)
  }

  override fun performAccessibilityAction(action: Int, arguments: android.os.Bundle?): Boolean {
    if (active && (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD || action == AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD)) {
      step(if (action == AccessibilityNodeInfo.ACTION_SCROLL_FORWARD) 1 else -1, 0)
      commit()
      return true
    }
    return super.performAccessibilityAction(action, arguments)
  }

  private fun commit() {
    val data = model ?: return
    val seconds = target
    cancel()
    if (seconds.isFinite() && abs(seconds - clock.position) > 0.01)
      PlaybackControls.perform(data.session, data.source, "seek", seconds)
    refresh()
  }

  private fun cancel() {
    target = Double.NaN
    grabbed = false
    dragging = false
    main.removeCallbacks(rest)
  }

  private fun recordFrame() {
    val now = SystemClock.uptimeMillis()
    if (firstKey >= 0) {
      Log.i("VelaControls", "Vela native controls key ${firstKey} drawn ${now}")
      firstKey = -1
    }
    if (frameStart == 0L) frameStart = now
    if (lastFrame != 0L) worstFrame = maxOf(worstFrame, now - lastFrame)
    lastFrame = now
    frameCount++
    if (now - frameStart >= 1000) {
      Log.i("VelaControls", "Vela native controls frames ${frameCount} worst ${worstFrame}ms")
      frameStart = now
      frameCount = 0
      worstFrame = 0
    }
  }

  companion object {
    private val decoder = Executors.newSingleThreadExecutor()

    private fun time(total: Long): String {
      val seconds = total.coerceAtLeast(0)
      val minutes = seconds / 60
      val tail = (seconds % 60).toString().padStart(2, '0')
      return if (minutes < 60) "$minutes:$tail" else "${minutes / 60}:${(minutes % 60).toString().padStart(2, '0')}:$tail"
    }
  }
}
