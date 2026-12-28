package app.ether.vela.guide

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.text.TextPaint
import android.text.TextUtils
import android.util.LruCache
import com.facebook.react.common.assets.ReactFontManager

/** Prepared labels and visible rows for the list and the controls around the shared canvas. */
internal class GuideTouchChrome(private val context: Context) {
  private val labels = LruCache<LabelKey, Label>(512)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val image = RectF()
  val top = RectF()
  private val listRows = ArrayList<ListRow>()
  private var visible = 0
  private var density = 1f
  private var width = 0f
  private var ruler = 0f
  private var rowHeight = 0f
  private var rtl = false
  private var style: GuideStyle? = null
  private var scale = 0f
  private var colours = GuideColours()
  private var popover = 0
  private var radius = 0f
  private var topLabel: Label? = null
  private var count: Label? = null

  fun prepare(data: GuideTouchData, g: GuideTouchGeometry, channels: List<GuideChannel>,
    facts: Map<String, GuideTouchFacts>, logos: GuideLogos, y: Double, density: Float, selected: String) {
    val current = data.grid.style
    if (style != current || scale != data.fontScale) {
      labels.evictAll()
      style = current
      scale = data.fontScale
    }
    colours = current.colours
    popover = data.popover
    radius = if (data.phone) 22f else data.controlRadius
    this.density = density
    width = g.width
    ruler = g.header
    rtl = g.rtl
    rowHeight = g.row
    count = label(data.count, 12f, colours.secondary, width - 24f)
    topLabel = label(if (data.phone) "↑" else data.top, if (data.phone) 20f else 14f, colours.ink, width - 40f)
    val topWidth = if (data.phone) 44f else maxOf(44f, (topLabel?.width ?: 0f) + 24f)
    val end = if (rtl) data.left + 8 else width - data.right - 8
    val bottom = g.height - data.bottom - 8
    top.set(if (rtl) end else end - topWidth, bottom - 44, if (rtl) end + topWidth else end, bottom)
    if (y <= 2 && (data.list || data.grid.now < 0)) top.setEmpty()
    visible = 0
    if (data.list) {
      val first = g.rowAt(y).coerceIn(0, channels.size)
      val last = (g.rowAt(y + g.body) + 1).coerceIn(first, channels.size)
      for (index in first until last) {
        val channel = channels[index]
        val info = facts[channel.id]
        if (visible == listRows.size) listRows.add(ListRow())
        val item = listRows[visible++]
        item.y = (g.rowTop(index) - y).toFloat() + ruler
        item.selected = selected == channel.id
        item.name = label(channel.name, 13f, colours.ink, 99f, true)
        item.number = label(channel.number, 11f, colours.secondary, 45f)
        item.title = label(info?.now.orEmpty(), 14f, colours.ink, width - 162f, true)
        item.remaining = label(info?.remaining.orEmpty(), 12f, colours.accent, width - 162f)
        item.next = label(info?.next.orEmpty(), 11f, colours.secondary, width - 162f)
        item.progress = (info?.progress ?: 0f).coerceIn(0f, 100f) / 100f
        item.bitmap = logos.bitmap(channel)
        item.monogram = label(channel.monogram, 12f, colours.secondary, 40f, true)
        item.favourite = label(if (info?.favourite ?: channel.favourite) "★" else "", 12f, colours.accent, 18f)
      }
    }
    for (i in visible until listRows.size) listRows[i].bitmap = null
  }

  fun drawList(canvas: Canvas) {
    canvas.drawColor(colours.background)
    val save = canvas.save()
    canvas.scale(density, density)
    canvas.clipRect(0f, ruler, width, canvas.height / density)
    var i = 0
    while (i < visible) {
      val item = listRows[i++]
      val y = item.y
      if (item.selected) block(canvas, 0f, y, width, y + rowHeight, 0f, colours.railOn)
      block(canvas, 10f, y + 7, 62f, y + 39, 7f, colours.logo)
      val bitmap = item.bitmap
      if (bitmap != null) {
        val fit = minOf(46f / bitmap.width, 26f / bitmap.height)
        val halfW = bitmap.width * fit / 2
        val halfH = bitmap.height * fit / 2
        val centre = if (rtl) width - 36f else 36f
        image.set(centre - halfW, y + 23 - halfH, centre + halfW, y + 23 + halfH)
        paint.color = -1
        canvas.drawBitmap(bitmap, null, image, paint)
      } else draw(canvas, item.monogram, 18f, y + 23)
      draw(canvas, item.number, 70f, y + 18)
      draw(canvas, item.favourite, 99f, y + 18)
      draw(canvas, item.name, 10f, y + rowHeight - 18)
      draw(canvas, item.title, 126f, y + rowHeight * 0.24f)
      draw(canvas, item.remaining, 126f, y + rowHeight * 0.52f)
      draw(canvas, item.next, 126f, y + rowHeight * 0.80f)
      if (item.progress > 0) {
        block(canvas, 126f, y + rowHeight - 4, width - 12, y + rowHeight - 2, 1f, colours.track)
        block(canvas, 126f, y + rowHeight - 4, 126f + (width - 138f) * item.progress,
          y + rowHeight - 2, 1f, colours.accent)
      }
      block(canvas, 0f, y + rowHeight - 1, width, y + rowHeight, 0f, colours.separator)
    }
    canvas.restoreToCount(save)
  }

  fun drawControls(canvas: Canvas, offset: Float, countHeight: Float) {
    val save = canvas.save()
    canvas.scale(density, density)
    if (countHeight > 0) {
      block(canvas, 0f, 0f, width, countHeight, 0f, colours.background)
      block(canvas, 0f, countHeight - 1, width, countHeight, 0f, colours.separator)
      draw(canvas, count, 12f, countHeight / 2)
    }
    if (!top.isEmpty) {
      paint.color = popover
      canvas.drawRoundRect(top.left, top.top + offset, top.right, top.bottom + offset, radius, radius, paint)
      topLabel?.let { it.draw(canvas, top.centerX() - it.width / 2, top.centerY() + offset) }
    }
    canvas.restoreToCount(save)
  }

  fun clear() {
    for (row in listRows) row.bitmap = null
  }

  private fun draw(canvas: Canvas, label: Label?, x: Float, y: Float) {
    if (label != null) label.draw(canvas, if (rtl) width - x - label.width else x, y)
  }

  private fun block(canvas: Canvas, left: Float, top: Float, right: Float, bottom: Float, r: Float, ink: Int) {
    paint.color = ink
    canvas.drawRoundRect(if (rtl) width - right else left, top, if (rtl) width - left else right, bottom, r, r, paint)
  }

  private fun label(value: String, size: Float, ink: Int, maxWidth: Float, bold: Boolean = false): Label? {
    if (value.isEmpty() || maxWidth < 8) return null
    val key = LabelKey(value, size, ink, maxWidth.toInt(), bold)
    labels.get(key)?.let { return it }
    val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG).apply {
      color = ink
      textSize = size * scale
      typeface = ReactFontManager.getInstance().getTypeface(
        (if (bold) style?.mediumFont else style?.font).orEmpty().ifEmpty { "sans-serif" },
        if (bold) 620 else 400, false, context.assets)
    }
    return Label(TextUtils.ellipsize(value, textPaint, maxWidth, TextUtils.TruncateAt.END).toString(), textPaint)
      .also { labels.put(key, it) }
  }

  private data class LabelKey(val text: String, val size: Float, val ink: Int, val width: Int, val bold: Boolean)
  private class Label(val text: String, val paint: TextPaint) {
    val width = paint.measureText(text)
    private val baseline = -(paint.ascent() + paint.descent()) / 2
    fun draw(canvas: Canvas, x: Float, y: Float) = canvas.drawText(text, x, y + baseline, paint)
  }

  private class ListRow {
    var y = 0f
    var selected = false
    var progress = 0f
    var bitmap: Bitmap? = null
    var name: Label? = null
    var number: Label? = null
    var title: Label? = null
    var remaining: Label? = null
    var next: Label? = null
    var monogram: Label? = null
    var favourite: Label? = null
  }
}
