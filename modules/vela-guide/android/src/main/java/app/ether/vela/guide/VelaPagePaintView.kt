package app.ether.vela.guide

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.drawable.Drawable
import com.bumptech.glide.Glide
import com.bumptech.glide.load.engine.DiskCacheStrategy
import com.bumptech.glide.load.engine.bitmap_recycle.BitmapPool
import com.bumptech.glide.load.resource.bitmap.BitmapTransformation
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.transition.Transition
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import org.json.JSONArray
import org.json.JSONObject
import java.security.MessageDigest
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/** One opaque image for the page, composed on Glide's decode thread before it reaches the view. */
class VelaPagePaintView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val imagePaint = Paint(Paint.FILTER_BITMAP_FLAG)
  private val fillPaint = Paint()
  private val destination = RectF()
  private var spec: ArtworkPaint? = null
  private var target: CustomTarget<Bitmap>? = null
  private var bitmap: Bitmap? = null

  init { setWillNotDraw(false) }

  fun setPaint(json: String) {
    if (spec?.key == json) return
    spec = runCatching { ArtworkPaint(json, JSONObject(json), resources.displayMetrics.density) }.getOrNull()
    load()
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    load()
  }

  override fun onDetachedFromWindow() {
    clearTarget()
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    destination.set(0f, 0f, w.toFloat(), h.toFloat())
    load()
  }

  private fun clearTarget() {
    bitmap = null
    val previous = target
    target = null
    if (previous != null) Glide.with(context.applicationContext).clear(previous)
  }

  private fun load() {
    clearTarget()
    invalidate()
    val next = spec ?: return
    if (!isAttachedToWindow || width <= 0 || height <= 0) return
    val requestWidth = max(1, width / 2)
    val requestHeight = max(1, height / 2)
    val request = object : CustomTarget<Bitmap>(requestWidth, requestHeight) {
      override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) {
        if (target !== this) return
        bitmap = resource
        invalidate()
      }

      override fun onLoadCleared(placeholder: Drawable?) {
        if (target !== this) return
        bitmap = null
        invalidate()
      }
    }
    target = request
    Glide.with(context.applicationContext).asBitmap().load(next.uri)
      .override(requestWidth, requestHeight)
      .diskCacheStrategy(DiskCacheStrategy.DATA)
      .transform(next)
      .into(request)
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val image = bitmap
    if (image == null) {
      fillPaint.color = spec?.fill ?: Color.BLACK
      canvas.drawRect(destination, fillPaint)
    } else {
      canvas.drawBitmap(image, null, destination, imagePaint)
    }
  }
}

private class ArtworkPaint(val key: String, private val configuration: JSONObject, private val density: Float) : BitmapTransformation() {
  val uri: String = configuration.getString("uri")
  val fill: Int = configuration.getInt("fill") or Color.BLACK

  override fun transform(pool: BitmapPool, source: Bitmap, width: Int, height: Int): Bitmap {
    val result = pool.get(width, height, Bitmap.Config.ARGB_8888)
    result.eraseColor(fill)
    val canvas = Canvas(result)
    val paint = Paint(Paint.DITHER_FLAG or Paint.FILTER_BITMAP_FLAG)
    val layers = configuration.getJSONArray("layers")
    for (index in 0 until layers.length()) {
      val layer = layers.getJSONObject(index)
      val bounds = layer.optJSONArray("bounds")?.rect(width, height) ?: RectF(0f, 0f, width.toFloat(), height.toFloat())
      if (layer.optBoolean("image")) {
        drawArtwork(canvas, paint, layer, bounds, source)
      } else {
        paint.shader = shader(layer, width, height)
        canvas.drawRect(bounds, paint)
        paint.shader = null
      }
    }
    result.setHasAlpha(false)
    return result
  }

  private fun drawArtwork(canvas: Canvas, paint: Paint, layer: JSONObject, bounds: RectF, source: Bitmap) {
    val inset = (layer.optDouble("inset", 0.0) * density / 2).toFloat()
    bounds.inset(inset, inset)
    if (bounds.isEmpty) return
    val xScale = bounds.width() / source.width
    val yScale = bounds.height() / source.height
    val scale = if (layer.optString("fit") == "contain") min(xScale, yScale) else max(xScale, yScale)
    val halfWidth = source.width * scale / 2
    val halfHeight = source.height * scale / 2
    val box = RectF(bounds.centerX() - halfWidth, bounds.centerY() - halfHeight,
      bounds.centerX() + halfWidth, bounds.centerY() + halfHeight)
    paint.alpha = (255 * layer.optDouble("opacity", 1.0)).roundToInt().coerceIn(0, 255)
    canvas.save()
    canvas.clipRect(bounds)
    canvas.drawBitmap(source, null, box, paint)
    canvas.restore()
    paint.alpha = 255
  }

  private fun shader(layer: JSONObject, width: Int, height: Int): Shader {
    val colors = layer.getJSONArray("colors")
    val stops = layer.getJSONArray("stops")
    val palette = IntArray(colors.length(), colors::getInt)
    val offsets = FloatArray(stops.length()) { stops.getDouble(it).toFloat() }
    val center = layer.optJSONArray("center")
    if (center != null) {
      val radius = layer.getJSONArray("radius")
      val transform = Matrix().apply {
        setScale(radius.x(width), radius.y(height))
        postTranslate(center.x(width), center.y(height))
      }
      return RadialGradient(0f, 0f, 1f, palette, offsets, Shader.TileMode.CLAMP).apply { setLocalMatrix(transform) }
    }
    val from = layer.getJSONArray("from")
    val to = layer.getJSONArray("to")
    return LinearGradient(from.x(width), from.y(height), to.x(width), to.y(height), palette, offsets, Shader.TileMode.CLAMP)
  }

  override fun equals(other: Any?) = other is ArtworkPaint && key == other.key && density == other.density
  override fun hashCode() = 31 * key.hashCode() + density.hashCode()
  override fun updateDiskCacheKey(messageDigest: MessageDigest) {
    messageDigest.update("vela-page-paint-1:$density:$key".toByteArray(Charsets.UTF_8))
  }
}

private fun JSONArray.x(width: Int) = (getDouble(0) * width).toFloat()
private fun JSONArray.y(height: Int) = (getDouble(1) * height).toFloat()
private fun JSONArray.rect(width: Int, height: Int) = RectF(x(width), y(height),
  (getDouble(2) * width).toFloat(), (getDouble(3) * height).toFloat())
