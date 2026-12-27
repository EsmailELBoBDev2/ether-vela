package app.ether.vela.list

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import android.graphics.drawable.Drawable
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.text.TextUtils
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import com.bumptech.glide.Glide
import com.bumptech.glide.load.model.GlideUrl
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.transition.Transition
import org.json.JSONObject

internal data class ListPalette(
  val height: Float, val ink: Int, val secondary: Int, val accent: Int, val focus: Int,
  val focusInk: Int?, val focusEdge: Int, val selected: Int, val background: Int,
  val separator: Int, val imageBackground: Int, val font: String, val titleSize: Float,
  val titleWeight: Int, val detailSize: Float, val padding: Float, val gap: Float,
  val radius: Float, val inset: Float, val imageWidth: Float, val imageHeight: Float, val imageRadius: Float,
  val checkLeading: Boolean,
) {
  constructor(raw: JSONObject) : this(
    raw.optDouble("height", 44.0).toFloat(), raw.optInt("ink"), raw.optInt("secondary"), raw.optInt("accent"),
    raw.optInt("focus"), if (raw.has("focusInk")) raw.optInt("focusInk") else null, raw.optInt("focusEdge"),
    raw.optInt("selected"), raw.optInt("background"), raw.optInt("separator"), raw.optInt("imageBackground"),
    raw.optString("font"), raw.optDouble("titleSize", 14.0).toFloat(), raw.optString("titleWeight").toIntOrNull() ?: 400,
    raw.optDouble("detailSize", 12.0).toFloat(), raw.optDouble("padding", 14.0).toFloat(),
    raw.optDouble("gap", 10.0).toFloat(), raw.optDouble("radius", 0.0).toFloat(),
    raw.optDouble("inset", 0.0).toFloat(), raw.optDouble("imageWidth", 0.0).toFloat(),
    raw.optDouble("imageHeight", 0.0).toFloat(), raw.optDouble("imageRadius", 0.0).toFloat(),
    raw.optString("check") == "leading",
  )
}

internal class DrawnRow(private val owner: VelaListView) : View(owner.context) {
  private data class Label(val layout: StaticLayout, val x: Float, val y: Float, val ink: Int, val contrast: Boolean)
  private var row: Row? = null
  private var lit = false
  private var chosen = false
  private val brush = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private var labels = emptyList<Label>()
  private val imageBox = RectF()
  private val pictureBox = RectF()
  private var image: Bitmap? = null
  private var target: CustomTarget<Bitmap>? = null
  private var imageKey: String? = null

  fun bind(value: Row, focused: Boolean) {
    row = value
    contentDescription = value.label.ifEmpty {
      listOf(value.leading, value.title, value.detail, value.extra, value.trailing).filter(String::isNotEmpty).joinToString(", ")
    }
    setTag(com.facebook.react.R.id.react_test_id, value.testId.ifEmpty { null })
    isEnabled = value.canSelect
    isClickable = value.canSelect
    isLongClickable = value.canSelect && owner.hasRowMenu
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    val extent = owner.rowHeight
    if (layoutParams?.height != extent) layoutParams = ViewGroup.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, extent)
    prepare()
    highlight(focused)
    if (isAttachedToWindow) loadImage()
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    val value = row ?: return
    if (value.kind == "heading" && android.os.Build.VERSION.SDK_INT >= 28) info.isHeading = true
    if (value.kind == "choice") {
      info.className = android.widget.CheckedTextView::class.java.name
      info.isCheckable = true
      info.isChecked = chosen
    } else if (value.canSelect) info.className = android.widget.Button::class.java.name
  }

  fun highlight(focused: Boolean) {
    lit = focused
    val now = row?.let(owner::isChosen) ?: false
    if (now != chosen) {
      chosen = now
      isSelected = chosen
      prepare()
    }
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    prepare()
    if (isAttachedToWindow) loadImage()
  }

  private fun start(x: Float, width: Float) = if (owner.rtl) this.width - x - width else x

  private fun prepare() {
    val value = row ?: return
    if (width == 0) return
    val p = owner.palette
    val padding = owner.px(p.padding)
    val gap = owner.px(p.gap)
    val rowHeight = owner.rowHeight.toFloat()
    var left = padding
    var right = width - padding
    val output = ArrayList<Label>(6)
    val titleSize = owner.px(p.titleSize * owner.fontScale)
    val detailSize = owner.px(p.detailSize * owner.fontScale)
    val family = Typeface.create(p.font.ifEmpty { "sans-serif" }, Typeface.NORMAL)

    fun text(value: String, x: Float, w: Float, y: Float, size: Float, color: Int, weight: Int = 400) {
      if (value.isEmpty() || w < 1) return
      val paint = TextPaint(Paint.ANTI_ALIAS_FLAG)
      paint.textSize = size
      paint.typeface = if (android.os.Build.VERSION.SDK_INT >= 28) Typeface.create(family, weight, false)
        else if (weight >= 600) Typeface.create(family, Typeface.BOLD) else family
      val layout = StaticLayout.Builder.obtain(value, 0, value.length, paint, w.toInt())
        .setAlignment(if (owner.rtl) Layout.Alignment.ALIGN_OPPOSITE else Layout.Alignment.ALIGN_NORMAL)
        .setTextDirection(if (owner.rtl) TextDirectionHeuristics.FIRSTSTRONG_RTL else TextDirectionHeuristics.FIRSTSTRONG_LTR)
        .setIncludePad(false).setMaxLines(1).setEllipsize(TextUtils.TruncateAt.END).build()
      output.add(Label(layout, start(x, w), y - layout.height / 2f, color, true))
    }

    val checkWidth = owner.px(maxOf(14f, p.titleSize))
    if (p.checkLeading) {
      if (chosen) text("✓", left, checkWidth, rowHeight / 2, titleSize, p.accent)
      left += checkWidth + gap
    }
    val tail = when {
      chosen && !p.checkLeading && value.kind != "track" -> "✓"
      value.trailing.isNotEmpty() -> value.trailing
      value.marked -> "★"
      else -> ""
    }
    if (tail.isNotEmpty()) {
      val w = owner.px(if (value.trailing.isNotEmpty()) 54f else maxOf(16f, p.titleSize))
      right -= w
      text(tail, right, w, rowHeight / 2, detailSize, if (value.trailing.isNotEmpty()) p.secondary else p.accent)
      right -= gap
    }
    if (value.leading.isNotEmpty() && value.kind != "channel") {
      val w = owner.px(if (value.kind == "track") 28f else 24f)
      text(value.leading, left, w, rowHeight / 2, detailSize, p.secondary, 600)
      left += w + gap
    }
    imageBox.setEmpty()
    if (p.imageWidth > 0 && (value.kind == "channel" || value.image.isNotEmpty())) {
      val w = owner.px(p.imageWidth)
      val h = minOf(rowHeight, owner.px(p.imageHeight))
      val x = start(left, w)
      imageBox.set(x, (rowHeight - h) / 2, x + w, (rowHeight + h) / 2)
      if (image == null) {
        val fallback = value.title.trim().split(Regex("\\s+"), limit = 3).take(2).mapNotNull { it.firstOrNull()?.uppercase() }.joinToString("")
        text(fallback, left + w * .27f, w * .7f, rowHeight / 2, detailSize, p.secondary, 600)
      }
      left += w + gap
    }
    val w = right - left
    val name = if (value.kind == "channel" && value.leading.isNotEmpty()) "${value.leading} · ${value.title}" else value.title
    val lines = 1 + (if (value.detail.isNotEmpty()) 1 else 0) + (if (value.extra.isNotEmpty()) 1 else 0)
    val step = maxOf(titleSize, detailSize) * 1.23f
    val y = rowHeight / 2 - (lines - 1) * step / 2
    text(name, left, w, y, titleSize, if (value.kind == "heading") p.secondary else p.ink, p.titleWeight)
    text(value.detail, left, w, y + step, detailSize, p.secondary)
    text(value.extra, left, w, y + step * (lines - 1), detailSize, p.secondary)
    labels = output
    placeImage()
  }

  fun loadImage() {
    val uri = row?.image ?: return
    val width = imageBox.width().toInt()
    val height = imageBox.height().toInt()
    if (uri.isEmpty() || width <= 0 || height <= 0) {
      if (imageKey != null) clearImage()
      return
    }
    val key = "$uri|$width|$height"
    if (key == imageKey) return
    clearImage()
    imageKey = key
    val request = object : CustomTarget<Bitmap>(width, height) {
      override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) {
        if (imageKey != key) return
        image = resource
        prepare()
        invalidate()
      }
      override fun onLoadCleared(placeholder: Drawable?) {}
    }
    target = request
    Glide.with(context.applicationContext).asBitmap().load(GlideUrl(uri)).fitCenter().into(request)
  }

  fun clearImage() {
    target?.let { Glide.with(context.applicationContext).clear(it) }
    target = null
    image = null
    imageKey = null
    prepare()
    invalidate()
  }

  private fun placeImage() {
    val bitmap = image ?: return
    val scale = minOf(imageBox.width() / bitmap.width, imageBox.height() / bitmap.height)
    val w = bitmap.width * scale / 2
    val h = bitmap.height * scale / 2
    pictureBox.set(imageBox.centerX() - w, imageBox.centerY() - h, imageBox.centerX() + w, imageBox.centerY() + h)
  }

  override fun onDraw(canvas: Canvas) {
    val value = row ?: return
    val p = owner.palette
    val inset = owner.px(p.inset)
    val radius = owner.px(p.radius)
    brush.color = when {
      lit || isPressed -> p.focus
      chosen && value.id == owner.selectedId -> p.selected
      else -> p.background
    }
    canvas.drawRoundRect(0f, inset, width.toFloat(), height - inset, radius, radius, brush)
    if (lit && p.focusEdge != 0) {
      brush.color = p.focusEdge
      brush.style = Paint.Style.STROKE
      brush.strokeWidth = owner.px(2f)
      canvas.drawRoundRect(brush.strokeWidth / 2, inset + brush.strokeWidth / 2, width - brush.strokeWidth / 2, height - inset - brush.strokeWidth / 2, radius, radius, brush)
      brush.style = Paint.Style.FILL
    }
    if (p.separator != 0) {
      brush.color = p.separator
      canvas.drawRect(0f, height - owner.px(1f), width.toFloat(), height.toFloat(), brush)
    }
    if (!imageBox.isEmpty) {
      brush.color = p.imageBackground
      val imageRadius = owner.px(p.imageRadius)
      canvas.drawRoundRect(imageBox, imageRadius, imageRadius, brush)
      brush.alpha = 255
      image?.let { canvas.drawBitmap(it, null, pictureBox, brush) }
    }
    for (index in labels.indices) {
      val text = labels[index]
      text.layout.paint.color = if (lit && text.contrast) p.focusInk ?: text.ink else text.ink
      text.layout.paint.alpha = if (value.disabled) 135 else 255
      canvas.save()
      canvas.translate(text.x, text.y)
      text.layout.draw(canvas)
      canvas.restore()
    }
    if (value.progress >= 0f) {
      val left = owner.px(p.padding + if (imageBox.isEmpty) 0f else p.imageWidth + p.gap)
      val w = (width - left - owner.px(p.padding)).coerceAtLeast(0f)
      val y = height - owner.px(p.inset + 5f)
      brush.color = p.separator
      canvas.drawRect(start(left, w), y, start(left, w) + w, y + owner.px(2f), brush)
      val elapsed = w * value.progress.coerceIn(0f, 1f)
      brush.color = p.accent
      canvas.drawRect(start(left, elapsed), y, start(left, elapsed) + elapsed, y + owner.px(2f), brush)
    }
  }
}
