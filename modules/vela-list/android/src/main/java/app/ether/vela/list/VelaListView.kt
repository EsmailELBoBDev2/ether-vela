package app.ether.vela.list

import android.app.UiModeManager
import android.content.Context
import android.content.res.Configuration
import android.graphics.Canvas
import android.os.SystemClock
import android.util.Log
import android.view.Choreographer
import android.view.KeyEvent
import android.view.View
import android.view.ViewGroup
import androidx.recyclerview.widget.LinearLayoutManager
import androidx.recyclerview.widget.RecyclerView
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import expo.modules.kotlin.viewevent.EventDispatcher
import org.json.JSONObject
import java.lang.ref.WeakReference
import java.util.concurrent.Executors

class VelaListView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private companion object {
    val decoder = Executors.newSingleThreadExecutor()
  }

  private val onPick by EventDispatcher<Map<String, Any>>()
  private val onRowFocus by EventDispatcher<Map<String, Any>>()
  private val onRowMenu by EventDispatcher<Map<String, Any>>()
  private val onClose by EventDispatcher<Map<String, Any>>()
  private val onWindow by EventDispatcher<Map<String, Any>>()
  private val density = resources.displayMetrics.density
  private val tv = (context.getSystemService(Context.UI_MODE_SERVICE) as? UiModeManager)
    ?.currentModeType == Configuration.UI_MODE_TYPE_TELEVISION
  private val manager = LinearLayoutManager(context)
  override val shouldUseAndroidLayout = true
  private val recycler: RecyclerView = object : RecyclerView(context) {
    override fun dispatchKeyEvent(event: KeyEvent): Boolean = handleListKey(event) || super.dispatchKeyEvent(event)
    override fun onFocusChanged(focused: Boolean, direction: Int, previous: android.graphics.Rect?) {
      super.onFocusChanged(focused, direction, previous)
      if (focused && cursor < 0) setCursor(initial())
      repaint(cursor)
      if (focused) reportFocus(rest = true)
    }
    override fun dispatchDraw(canvas: Canvas) {
      super.dispatchDraw(canvas)
      if (diagnostics && pendingKeys.isNotEmpty()) {
        val drawn = SystemClock.uptimeMillis()
        while (pendingKeys.isNotEmpty()) Log.i("VelaList", "Vela native list key ${pendingKeys.removeFirst()} drawn $drawn")
      }
    }
  }

  internal var palette = ListPalette(JSONObject())
    private set
  internal var selectedId = ""
  internal var autoFocus = false
  internal var trap = false
  internal var active = true
  internal var still = false
  internal var fontScale = 1f
  internal var rtl = false
  internal var diagnostics = false
  internal var dismissible = false
  internal var hasRowMenu = false
  internal var bottomPadding = 0f
  private var rows = Rows(-1, emptyList(), emptyMap())
  private var appliedSelection = ""
  private var appliedPalette = palette
  private var appliedScale = fontScale
  private var appliedRTL = rtl
  private var cursor = -1
  private var selectDown = false
  private var longPressed = false
  private var prior = WeakReference<View>(null)
  private var top = 0
  private val pendingKeys = ArrayDeque<Long>()
  private var lastFocus = -100L
  private var lastWindow = -100L
  private var previousWindow = Triple(-1, -1, -1)
  private val focusAtRest = Runnable { reportFocus(rest = true) }
  private val contextPress = Runnable {
    if (selectDown && hasRowMenu && recycler.hasFocus() && cursor >= 0) {
      longPressed = true
      emitRow(cursor, menu = true)
    }
  }
  private val visible = Runnable { reportWindow() }
  private var frameStart = 0L
  private var lastFrame = 0L
  private var frames = 0
  private var worstFrame = 0L
  private val frame = object : Choreographer.FrameCallback {
    override fun doFrame(now: Long) {
      if (!diagnostics || !isAttachedToWindow) return
      if (lastFrame != 0L) worstFrame = maxOf(worstFrame, now - lastFrame)
      if (frameStart == 0L) frameStart = now
      lastFrame = now
      frames++
      if (now - frameStart >= 1_000_000_000L) {
        Log.i("VelaList", "Vela native list frames $frames worst ${worstFrame / 1_000_000.0} ms")
        frames = 0
        worstFrame = 0
        frameStart = now
      }
      Choreographer.getInstance().postFrameCallback(this)
    }
  }
  private var measuring = false

  private inner class Holder(val row: DrawnRow) : RecyclerView.ViewHolder(row)
  private val listAdapter = object : RecyclerView.Adapter<Holder>() {
    override fun getItemCount() = rows.values.size
    override fun onCreateViewHolder(parent: ViewGroup, viewType: Int): Holder {
      val row = DrawnRow(this@VelaListView)
      val holder = Holder(row)
      row.setOnClickListener { emitRow(holder.bindingAdapterPosition) }
      row.setOnLongClickListener {
        if (!hasRowMenu) false else {
          emitRow(holder.bindingAdapterPosition, menu = true)
          true
        }
      }
      return holder
    }

    override fun onBindViewHolder(holder: Holder, position: Int) {
      holder.row.bind(rows.values[position], position == cursor && recycler.hasFocus())
    }

    override fun onViewAttachedToWindow(holder: Holder) = holder.row.loadImage()
    override fun onViewDetachedFromWindow(holder: Holder) = holder.row.clearImage()
    override fun onViewRecycled(holder: Holder) = holder.row.clearImage()
  }

  init {
    addView(recycler, LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
    recycler.layoutManager = manager
    recycler.adapter = listAdapter
    recycler.descendantFocusability = ViewGroup.FOCUS_BLOCK_DESCENDANTS
    recycler.itemAnimator = null
    recycler.setHasFixedSize(true)
    recycler.clipToPadding = false
    recycler.overScrollMode = View.OVER_SCROLL_NEVER
    recycler.addOnScrollListener(object : RecyclerView.OnScrollListener() {
      override fun onScrolled(view: RecyclerView, dx: Int, dy: Int) {
        removeCallbacks(visible)
        val now = SystemClock.uptimeMillis()
        postDelayed(visible, (100 - (now - lastWindow)).coerceAtLeast(0))
      }
    })
  }

  internal fun px(points: Float) = density * points
  internal val rowHeight get() = px(palette.height * fontScale.coerceAtLeast(1f)).toInt().coerceAtLeast(1)
  internal fun isChosen(row: Row) = row.id == selectedId || row.checked

  internal fun receive(json: String) {
    // Use the view only when committing the decoded result on its UI thread.
    val target = WeakReference(this)
    decoder.execute {
      val result = runCatching {
        val data = JSONObject(json)
        val array = data.getJSONArray("rows")
        val items = ArrayList<Row>(array.length())
        val index = HashMap<String, Int>(array.length())
        for (i in 0 until array.length()) {
          val value = array.getJSONObject(i)
          val id = value.getString("id")
          index[id] = i
          items.add(Row(id, value.getString("title"), value.optString("kind"), value.optString("detail"),
            value.optString("extra"), value.optString("leading"), value.optString("trailing"),
            value.optString("image"), value.optBoolean("checked"), value.optBoolean("marked"),
            value.optBoolean("disabled"), value.optDouble("progress", -1.0).toFloat(),
            value.optString("label"), value.optString("testID")))
        }
        Rows(data.getLong("generation"), items, index)
      }.getOrNull() ?: return@execute
      android.os.Handler(android.os.Looper.getMainLooper()).post { target.get()?.applyRows(result) }
    }
  }

  private fun applyRows(next: Rows) {
    if (next.generation <= rows.generation) return
    val first = rows.generation < 0 || rows.values.isEmpty()
    val id = rows.values.getOrNull(cursor)?.id
    rows = next
    cursor = rows.indices[id]?.takeIf { rows.values[it].canSelect } ?: initial()
    listAdapter.notifyDataSetChanged()
    if (first && selectedId.isNotEmpty()) reveal(rows.indices[selectedId] ?: cursor)
    post(visible)
    takeFocus()
  }

  private fun initial(): Int = rows.indices[selectedId]?.takeIf { rows.values[it].canSelect }
    ?: nextSelectable(rows.values, -1, 1)

  internal fun setPalette(json: String) {
    runCatching { ListPalette(JSONObject(json)) }.onSuccess { if (it != palette) palette = it }
  }

  internal fun applyProps() {
    recycler.isFocusable = active && (tv || !recycler.isInTouchMode)
    recycler.layoutDirection = if (rtl) LAYOUT_DIRECTION_RTL else LAYOUT_DIRECTION_LTR
    val bottom = px(bottomPadding).toInt()
    if (recycler.paddingBottom != bottom) recycler.setPadding(0, 0, 0, bottom)
    if (appliedPalette != palette || appliedScale != fontScale || appliedRTL != rtl) {
      appliedPalette = palette
      appliedScale = fontScale
      appliedRTL = rtl
      listAdapter.notifyDataSetChanged()
    }
    if (appliedSelection != selectedId) {
      repaint(rows.indices[appliedSelection] ?: -1)
      repaint(rows.indices[selectedId] ?: -1)
      appliedSelection = selectedId
    }
    if (diagnostics != measuring) {
      measuring = diagnostics
      lastFrame = 0
      frameStart = 0
      frames = 0
      worstFrame = 0
      val choreographer = Choreographer.getInstance()
      if (diagnostics && isAttachedToWindow) choreographer.postFrameCallback(frame) else choreographer.removeFrameCallback(frame)
    }
    if (!active && recycler.hasFocus()) giveFocusBack()
    takeFocus()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    if (diagnostics) Choreographer.getInstance().postFrameCallback(frame)
    post { takeFocus() }
  }

  override fun onDetachedFromWindow() {
    val restore = recycler.hasFocus()
    removeCallbacks(visible)
    removeCallbacks(focusAtRest)
    removeCallbacks(contextPress)
    selectDown = false
    Choreographer.getInstance().removeFrameCallback(frame)
    if (restore) giveFocusBack()
    super.onDetachedFromWindow()
  }

  private fun takeFocus() {
    if (!tv || !active || !autoFocus || !isAttachedToWindow || recycler.hasFocus()) return
    val source = rootView.findFocus()
    if (source != null && source !== recycler) prior = WeakReference(source)
    recycler.requestFocus()
  }

  private fun giveFocusBack() {
    val target = prior.get()
    prior.clear()
    if (target?.isAttachedToWindow == true) target.requestFocus()
  }

  internal fun toTop(serial: Int) {
    if (top == serial) return
    top = serial
    manager.scrollToPositionWithOffset(0, 0)
    setCursor(initial(), reveal = false)
  }

  private fun reveal(index: Int) {
    if (index < 0 || index in manager.findFirstCompletelyVisibleItemPosition()..manager.findLastCompletelyVisibleItemPosition()) return
    val first = manager.findFirstVisibleItemPosition()
    val offset = if (first < 0 || index <= first) 0 else (recycler.height - rowHeight).coerceAtLeast(0)
    manager.scrollToPositionWithOffset(index, offset)
  }

  private fun repaint(index: Int) {
    val row = recycler.findViewHolderForAdapterPosition(index)?.itemView as? DrawnRow ?: return
    row.highlight(index == cursor && recycler.hasFocus())
  }

  private fun setCursor(index: Int, reveal: Boolean = true) {
    if (index < 0 || index == cursor) return
    val old = cursor
    cursor = index
    if (reveal) reveal(index)
    repaint(old)
    repaint(cursor)
  }

  // MainActivity asks the focused list before broadcasting nav keys to React.
  fun handleListKey(event: KeyEvent): Boolean {
    if (!active || !recycler.hasFocus()) return false
    val down = event.action == KeyEvent.ACTION_DOWN
    return when (event.keyCode) {
      KeyEvent.KEYCODE_DPAD_UP, KeyEvent.KEYCODE_DPAD_DOWN -> {
        if (!down) {
          removeCallbacks(focusAtRest)
          reportFocus(rest = true)
          true
        } else {
          val step = if (event.keyCode == KeyEvent.KEYCODE_DPAD_DOWN) 1 else -1
          val next = nextSelectable(rows.values, cursor, step)
          if (next < 0 && !trap) return false
          noteKey(event)
          setCursor(next)
          reportFocus(rest = false)
          removeCallbacks(focusAtRest)
          postDelayed(focusAtRest, 150)
          true
        }
      }
      KeyEvent.KEYCODE_DPAD_LEFT, KeyEvent.KEYCODE_DPAD_RIGHT -> {
        if (trap && down) noteKey(event)
        trap
      }
      KeyEvent.KEYCODE_DPAD_CENTER, KeyEvent.KEYCODE_ENTER, KeyEvent.KEYCODE_NUMPAD_ENTER -> {
        if (down && event.repeatCount == 0) {
          noteKey(event)
          selectDown = true
          longPressed = false
          if (hasRowMenu) postDelayed(contextPress, android.view.ViewConfiguration.getLongPressTimeout().toLong())
        } else if (!down) {
          removeCallbacks(contextPress)
          if (selectDown && !longPressed && !event.isCanceled) emitRow(cursor)
          selectDown = false
        }
        true
      }
      KeyEvent.KEYCODE_BACK, KeyEvent.KEYCODE_ESCAPE -> {
        if (dismissible && !down && !event.isCanceled) onClose(emptyMap())
        dismissible
      }
      else -> false
    }
  }

  private fun noteKey(event: KeyEvent) {
    if (!diagnostics) return
    pendingKeys.addLast(event.eventTime)
    recycler.invalidate()
  }

  private fun fact(index: Int): Map<String, Any>? {
    val row = rows.values.getOrNull(index) ?: return null
    val view = recycler.findViewHolderForAdapterPosition(index)?.itemView ?: recycler
    val point = IntArray(2)
    view.getLocationInWindow(point)
    return mapOf("id" to row.id, "index" to index, "x" to point[0] / density, "y" to point[1] / density,
      "width" to view.width / density, "height" to view.height / density)
  }

  private fun emitRow(index: Int, menu: Boolean = false) {
    if (!active || rows.values.getOrNull(index)?.canSelect != true) return
    val event = fact(index) ?: return
    if (menu) onRowMenu(event) else onPick(event)
  }

  private fun reportFocus(rest: Boolean) {
    if (!recycler.hasFocus()) return
    val now = SystemClock.uptimeMillis()
    if (!rest && now - lastFocus < 100) return
    val value = fact(cursor) ?: return
    lastFocus = now
    onRowFocus(value)
  }

  private fun reportWindow() {
    val first = manager.findFirstVisibleItemPosition()
    val last = manager.findLastVisibleItemPosition()
    if (first < 0 || last < 0) return
    val offset = (first * rowHeight - (manager.findViewByPosition(first)?.top ?: 0)).coerceAtLeast(0)
    val window = Triple(first, last, offset)
    if (window == previousWindow) return
    previousWindow = window
    lastWindow = SystemClock.uptimeMillis()
    onWindow(mapOf("first" to first, "last" to last, "offset" to offset / density, "height" to recycler.height / density))
  }
}
