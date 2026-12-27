package app.ether.vela.collection

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.Path
import android.graphics.RectF
import android.graphics.Shader
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.text.TextUtils
import android.util.LruCache
import androidx.core.graphics.PathParser
import com.facebook.react.common.assets.ReactFontManager
import com.facebook.yoga.*
import org.json.JSONObject
import kotlin.math.ceil
import kotlin.math.cos
import kotlin.math.sin

private fun JSONObject.hasValue(key: String) = has(key) && !isNull(key)

private inline fun JSONObject.length(key: String, dp: Float, points: (Float) -> Unit, percent: (Float) -> Unit) {
  when (val value = opt(key)) {
    is Number -> points(value.toFloat() * dp)
    is String -> if (value.endsWith("%")) value.dropLast(1).toFloatOrNull()?.let(percent) else Unit
  }
}

private inline fun <reified T : Enum<T>> named(value: String, fallback: T): T =
  enumValues<T>().find { it.name.equals(value.replace('-', '_'), ignoreCase = true) } ?: fallback

internal class CardDrawing(private val context: Context) {
  private val dp = context.resources.displayMetrics.density
  private val textCache = LruCache<TextKey, StaticLayout>(192)
  private val svgCache = LruCache<String, Path>(64)
  private val paint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private data class TextKey(val text: String, val width: Int, val style: String, val lines: Int, val scale: Float, val rtl: Boolean)

  internal class Layer(val spec: Draw, val bounds: RectF) {
    var children: Array<Layer> = emptyArray()
    var fallback: Scene? = null
    var bitmap: Bitmap? = null
    var loaded = false
    var fill = Color.TRANSPARENT
    var border = Color.TRANSPARENT
    var outline = Color.TRANSPARENT
    var borderWidth = 0f
    var outlineWidth = 0f
    var outlineOffset = 0f
    var colour = Color.WHITE
    var radius = 0f
    var clip: Path? = null
    var opacity = 255
    var shader: Shader? = null
    var text: StaticLayout? = null
    var paths: Array<Path> = emptyArray()
    var vectorBox = floatArrayOf(0f, 0f, 24f, 24f)
    var scaleX = 1f
    var scaleY = 1f
    var offsetX = 0f
    var offsetY = 0f
    val imageBounds = RectF()
  }

  internal class Scene(val layers: Array<Layer>, val images: Array<Layer>)

  fun colour(value: String, default: Int = Color.TRANSPARENT): Int {
    if (value.isEmpty()) return default
    return cssColour(value, default)
  }

  private fun cssColour(value: String, default: Int): Int {
    val v = value.trim()
    if (v.startsWith("rgb")) {
      val parts = v.substringAfter('(').substringBefore(')').split(',').map { it.trim().toFloatOrNull() ?: return default }
      if (parts.size >= 3) return Color.argb(((parts.getOrNull(3) ?: 1f) * 255).toInt(),
        parts[0].toInt(), parts[1].toInt(), parts[2].toInt())
    }
    return try {
      val h = v.removePrefix("#")
      val full = when (h.length) {
        3, 4 -> h.flatMap { listOf(it, it) }.joinToString("")
        else -> h
      }
      Color.parseColor(when {
        !v.startsWith("#") -> v
        full.length == 8 -> "#" + full.takeLast(2) + full.take(6)
        else -> "#$full"
      })
    } catch (_: IllegalArgumentException) { default }
  }

  private fun lettering(draw: Draw, width: Int, rtl: Boolean): StaticLayout {
    val style = draw.style
    val scale = context.resources.configuration.fontScale
    val key = TextKey(draw.text, width, style.toString(), draw.lines, scale, rtl)
    textCache.get(key)?.let { return it }
    val textPaint = TextPaint(Paint.ANTI_ALIAS_FLAG).apply {
      textSize = style.float("fontSize", 16f) * dp * scale
      color = colour(style.optString("color"), Color.WHITE)
      val family = style.optString("fontFamily", "sans-serif")
      val weight = style.optString("fontWeight").let { if (it == "bold") 700 else it.toIntOrNull() ?: 400 }
      typeface = ReactFontManager.getInstance().getTypeface(family, weight, style.optString("fontStyle") == "italic", context.assets)
    }
    val text = when (style.optString("textTransform")) {
      "uppercase" -> draw.text.uppercase()
      "lowercase" -> draw.text.lowercase()
      else -> draw.text
    }
    val alignment = when (style.optString("textAlign")) {
      "center" -> Layout.Alignment.ALIGN_CENTER
      "left" -> if (rtl) Layout.Alignment.ALIGN_OPPOSITE else Layout.Alignment.ALIGN_NORMAL
      "right" -> if (rtl) Layout.Alignment.ALIGN_NORMAL else Layout.Alignment.ALIGN_OPPOSITE
      else -> Layout.Alignment.ALIGN_NORMAL
    }
    val layout = StaticLayout.Builder.obtain(text, 0, text.length, textPaint, width.coerceAtLeast(1))
      .setIncludePad(false).setAlignment(alignment)
      .setTextDirection(if (rtl) TextDirectionHeuristics.FIRSTSTRONG_RTL else TextDirectionHeuristics.FIRSTSTRONG_LTR)
      .setMaxLines(draw.lines).setEllipsize(TextUtils.TruncateAt.END).apply {
        if (style.hasValue("lineHeight")) setLineSpacing(style.float("lineHeight") * dp * scale -
          (textPaint.fontMetrics.descent - textPaint.fontMetrics.ascent), 1f)
      }.build()
    textCache.put(key, layout)
    return layout
  }

  private fun yoga(draw: Draw, rtl: Boolean): YogaNode = YogaNodeFactory.create().apply {
    val s = draw.style
    s.length("width", dp, ::setWidth, ::setWidthPercent)
    s.length("height", dp, ::setHeight, ::setHeightPercent)
    s.length("minWidth", dp, ::setMinWidth, ::setMinWidthPercent)
    s.length("minHeight", dp, ::setMinHeight, ::setMinHeightPercent)
    s.length("maxWidth", dp, ::setMaxWidth, ::setMaxWidthPercent)
    s.length("maxHeight", dp, ::setMaxHeight, ::setMaxHeightPercent)
    s.length("flexBasis", dp, ::setFlexBasis, ::setFlexBasisPercent)
    s.length("rowGap", dp, { setGap(YogaGutter.ROW, it) }, { setGapPercent(YogaGutter.ROW, it) })
    s.length("columnGap", dp, { setGap(YogaGutter.COLUMN, it) }, { setGapPercent(YogaGutter.COLUMN, it) })
    flexDirection = named(s.optString("flexDirection"), YogaFlexDirection.COLUMN)
    justifyContent = named(s.optString("justifyContent"), YogaJustify.FLEX_START)
    alignItems = named(s.optString("alignItems"), YogaAlign.STRETCH)
    alignSelf = named(s.optString("alignSelf"), YogaAlign.AUTO)
    alignContent = named(s.optString("alignContent"), YogaAlign.FLEX_START)
    wrap = named(s.optString("flexWrap"), YogaWrap.NO_WRAP)
    positionType = named(s.optString("position"), YogaPositionType.RELATIVE)
    flexGrow = s.float("flexGrow")
    flexShrink = s.float("flexShrink")
    if (s.hasValue("aspectRatio")) aspectRatio = s.float("aspectRatio")
    for (edge in arrayOf(YogaEdge.TOP, YogaEdge.RIGHT, YogaEdge.BOTTOM, YogaEdge.LEFT)) {
      val name = edge.name.lowercase()
      val side = name.replaceFirstChar(Char::uppercaseChar)
      s.length(name, dp, { setPosition(edge, it) }, { setPositionPercent(edge, it) })
      s.length("padding$side", dp, { setPadding(edge, it) }, { setPaddingPercent(edge, it) })
      if (s.optString("margin$side") == "auto") setMarginAuto(edge)
      else s.length("margin$side", dp, { setMargin(edge, it) }, { setMarginPercent(edge, it) })
      setBorder(edge, s.float("border${side}Width", s.float("borderWidth")) * dp)
    }
    if (draw.kind == "text") setMeasureFunction { _, available, mode, _, _ ->
      val limit = if (mode == YogaMeasureMode.UNDEFINED || !available.isFinite()) 2048 else ceil(available).toInt().coerceAtLeast(1)
      val text = lettering(draw, limit, rtl)
      val width = if (mode == YogaMeasureMode.EXACTLY) available else
        (0 until text.lineCount).maxOfOrNull { text.getLineMax(it) }?.coerceAtMost(limit.toFloat()) ?: 0f
      YogaMeasureOutput.make(ceil(width), text.height.toFloat())
    }
  }

  fun scene(list: List<Draw>, width: Float, height: Float, rtl: Boolean): Scene {
    val root = YogaNodeFactory.create().apply {
      setDirection(if (rtl) YogaDirection.RTL else YogaDirection.LTR)
      setWidth(width)
      setHeight(height)
    }
    val nodes = list.map { yoga(it, rtl) }
    for ((index, node) in nodes.withIndex()) {
      val parent = nodes.getOrNull(list[index].parent) ?: root
      parent.addChildAt(node, parent.childCount)
    }
    root.calculateLayout(width, height)
    val images = mutableListOf<Layer>()
    val layers = nodes.mapIndexed { index, node ->
      val draw = list[index]
      val s = draw.style
      val bounds = RectF(0f, 0f, node.layoutWidth, node.layoutHeight)
      Layer(draw, bounds).apply {
        offsetX = node.layoutX
        offsetY = node.layoutY
        radius = minOf(bounds.width(), bounds.height()) / 2f
        radius = minOf(radius, s.float("borderRadius", s.float("borderTopLeftRadius")) * dp).coerceAtLeast(0f)
        fill = colour(s.optString("backgroundColor"))
        border = colour(s.optString("borderColor"))
        outline = colour(s.optString("outlineColor"))
        outlineWidth = s.float("outlineWidth") * dp
        outlineOffset = s.float("outlineOffset") * dp
        borderWidth = s.float("borderWidth") * dp
        colour = colour(s.optString("color"), Color.WHITE)
        opacity = (s.float("opacity", 1f).coerceIn(0f, 1f) * 255).toInt()
        if (s.optString("overflow") == "hidden") clip = Path().apply { addRoundRect(bounds, radius, radius, Path.Direction.CW) }
        shader = gradient(s.optString("backgroundImage"), bounds)
        s.optJSONArray("transform")?.let { transforms ->
          for (i in 0 until transforms.length()) {
            val value = transforms.getJSONObject(i)
            scaleX *= value.float("scaleX", value.float("scale", 1f))
            scaleY *= value.float("scaleY", value.float("scale", 1f))
            offsetX += value.float("translateX") * dp
            offsetY += value.float("translateY") * dp
          }
        }
        when (draw.kind) {
          "text" -> text = lettering(draw, ceil(bounds.width()).toInt(), rtl)
          "image" -> {
            imageBounds.set(bounds)
            imageBounds.inset(minOf(draw.inset * dp, bounds.width() / 2f), minOf(draw.inset * dp, bounds.height() / 2f))
            if (draw.fallback.isNotEmpty()) fallback = scene(draw.fallback, bounds.width(), bounds.height(), rtl)
            images.add(this)
          }
          "icon" -> {
            val box = draw.viewBox.split(Regex("[ ,]+")).mapNotNull(String::toFloatOrNull)
            if (box.size == 4 && box[2] > 0 && box[3] > 0) vectorBox = box.toFloatArray()
            paths = draw.paths.mapNotNull { d ->
              val key = "${draw.evenOdd}:$d"
              svgCache.get(key) ?: runCatching { PathParser.createPathFromPathData(d) }.getOrNull()?.also { path ->
                if (draw.evenOdd) path.fillType = Path.FillType.EVEN_ODD
                svgCache.put(key, path)
              }
            }.toTypedArray()
          }
        }
      }
    }
    val children = Array(layers.size + 1) { mutableListOf<Layer>() }
    for ((index, layer) in layers.withIndex()) children[list[index].parent + 1].add(layer)
    fun sorted(list: List<Layer>) = list.sortedBy { it.spec.style.float("zIndex") }.toTypedArray()
    for (i in layers.indices) layers[i].children = sorted(children[i + 1])
    return Scene(sorted(children[0]), images.toTypedArray())
  }

  private fun gradient(css: String, bounds: RectF): Shader? {
    if (!css.startsWith("linear-gradient(") || bounds.isEmpty) return null
    val body = css.removePrefix("linear-gradient(").substringBeforeLast(')')
    val args = mutableListOf<String>()
    var depth = 0
    var start = 0
    for (i in body.indices) {
      when (body[i]) {
        '(' -> depth++
        ')' -> depth--
        ',' -> if (depth == 0) { args.add(body.substring(start, i).trim()); start = i + 1 }
      }
    }
    args.add(body.substring(start).trim())
    val first = args.first()
    val degrees = first.removeSuffix("deg").toFloatOrNull() ?: when (first) {
      "to top" -> 0f
      "to right" -> 90f
      "to left" -> 270f
      else -> 180f
    }
    if (first.endsWith("deg") || first.startsWith("to ")) args.removeAt(0)
    if (args.size < 2) return null
    val stop = Regex("^(.*?)(?:\\s+([+-]?[0-9.]+)%)?$")
    val colors = IntArray(args.size)
    val points = FloatArray(args.size)
    for ((i, raw) in args.withIndex()) {
      val match = stop.matchEntire(raw) ?: return null
      colors[i] = colour(match.groupValues[1])
      points[i] = match.groupValues[2].toFloatOrNull()?.div(100f)?.coerceIn(0f, 1f) ?: i.toFloat() / args.lastIndex
    }
    val angle = Math.toRadians(degrees.toDouble())
    val dx = sin(angle).toFloat()
    val dy = -cos(angle).toFloat()
    val reach = (kotlin.math.abs(dx) * bounds.width() + kotlin.math.abs(dy) * bounds.height()) / 2f
    if (reach <= 0f) return null
    return LinearGradient(bounds.centerX() - reach * dx, bounds.centerY() - reach * dy,
      bounds.centerX() + reach * dx, bounds.centerY() + reach * dy, colors, points, Shader.TileMode.CLAMP)
  }

  fun paint(canvas: Canvas, scene: Scene) {
    for (layer in scene.layers) paint(canvas, layer, 255)
  }

  private fun paint(canvas: Canvas, layer: Layer, alpha: Int) {
    val opacity = alpha * layer.opacity / 255
    if (opacity == 0) return
    val bounds = layer.bounds
    val save = canvas.save()
    canvas.translate(layer.offsetX, layer.offsetY)
    if (layer.scaleX != 1f || layer.scaleY != 1f) canvas.scale(layer.scaleX, layer.scaleY, bounds.centerX(), bounds.centerY())
    paint.style = Paint.Style.FILL
    if (layer.fill != Color.TRANSPARENT) {
      paint.color = layer.fill
      paint.alpha = Color.alpha(layer.fill) * opacity / 255
      canvas.drawRoundRect(bounds, layer.radius, layer.radius, paint)
    }
    if (layer.shader != null) {
      paint.shader = layer.shader
      paint.alpha = opacity
      canvas.drawRoundRect(bounds, layer.radius, layer.radius, paint)
      paint.shader = null
    }
    val clipSave = canvas.save()
    layer.clip?.let(canvas::clipPath)
    val bitmap = layer.bitmap
    if (bitmap != null && !bitmap.isRecycled) {
      paint.alpha = opacity
      canvas.drawBitmap(bitmap, null, layer.imageBounds, paint)
    } else if (!layer.loaded) {
      val fallback = layer.fallback
      if (fallback != null) for (child in fallback.layers) paint(canvas, child, opacity)
    }
    layer.text?.let { text ->
      val was = text.paint.alpha
      text.paint.alpha = was * opacity / 255
      text.draw(canvas)
      text.paint.alpha = was
    }
    if (layer.paths.isNotEmpty()) {
      val vectorSave = canvas.save()
      val box = layer.vectorBox
      canvas.scale(bounds.width() / box[2], bounds.height() / box[3])
      canvas.translate(-box[0], -box[1])
      paint.color = layer.colour
      paint.alpha = Color.alpha(layer.colour) * opacity / 255
      if (layer.spec.stroke) {
        paint.style = Paint.Style.STROKE
        paint.strokeWidth = 2f
        paint.strokeCap = Paint.Cap.ROUND
        paint.strokeJoin = Paint.Join.ROUND
      }
      for (path in layer.paths) canvas.drawPath(path, paint)
      canvas.restoreToCount(vectorSave)
    }
    for (child in layer.children) paint(canvas, child, opacity)
    canvas.restoreToCount(clipSave)
    paint.style = Paint.Style.STROKE
    if (layer.borderWidth > 0f) {
      paint.color = layer.border
      paint.alpha = Color.alpha(layer.border) * opacity / 255
      paint.strokeWidth = layer.borderWidth
      val inset = layer.borderWidth / 2f
      canvas.drawRoundRect(inset, inset, bounds.right - inset, bounds.bottom - inset, layer.radius, layer.radius, paint)
    }
    if (layer.outlineWidth > 0f) {
      paint.color = layer.outline
      paint.alpha = Color.alpha(layer.outline) * opacity / 255
      paint.strokeWidth = layer.outlineWidth
      val outset = layer.outlineWidth / 2f + layer.outlineOffset
      canvas.drawRoundRect(-outset, -outset, bounds.right + outset, bounds.bottom + outset, layer.radius, layer.radius, paint)
    }
    canvas.restoreToCount(save)
  }
}
