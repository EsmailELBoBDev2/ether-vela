package app.ether.vela.artwork

import android.content.Context
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.drawable.Drawable
import com.bumptech.glide.Glide
import com.bumptech.glide.MemoryCategory
import com.bumptech.glide.load.DataSource
import com.bumptech.glide.load.engine.GlideException
import com.bumptech.glide.load.model.GlideUrl
import com.bumptech.glide.load.resource.bitmap.CenterCrop
import com.bumptech.glide.load.resource.bitmap.FitCenter
import com.bumptech.glide.load.resource.bitmap.RoundedCorners
import kotlin.math.roundToInt
import com.bumptech.glide.request.RequestListener
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.target.Target
import com.bumptech.glide.request.transition.Transition
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.viewevent.EventDispatcher
import expo.modules.kotlin.views.ExpoView
import java.io.File

class VelaArtworkModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("VelaArtwork")

    // Expo Image prefetch uses a drawable preload even for disk requests.
    // A file target fetches encoded data without allocating a source-size bitmap.
    AsyncFunction("download") { uri: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext)
      Glide.with(context.applicationContext).downloadOnly().load(GlideUrl(uri))
        .into(object : CustomTarget<File>() {
          override fun onResourceReady(resource: File, transition: Transition<in File>?) = promise.resolve(true)
          override fun onLoadFailed(errorDrawable: Drawable?) = promise.resolve(false)
          override fun onLoadCleared(placeholder: Drawable?) = Unit
        })
      Unit
    }

    View(VelaArtworkView::class) {
      Events("onLoadError")
      Prop("uri") { view: VelaArtworkView, uri: String? -> view.uri = uri }
      Prop("cornerRadius") { view: VelaArtworkView, points: Double -> view.cornerRadius = (points * view.resources.displayMetrics.density).roundToInt() }
      Prop("contain") { view: VelaArtworkView, contain: Boolean -> view.contain = contain }
      OnViewDidUpdateProps { view: VelaArtworkView -> view.refresh() }
    }
  }
}

// Clipping detaches a shelf without destroying its views. Release active resources
// there so they become evictable, even when the lazy prefix retains every tile.
class VelaArtworkView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val onLoadError by EventDispatcher<Map<String, Any?>>()
  var uri: String? = null
  var contain = false
  var cornerRadius = 0
  private val manager = Glide.with(context.applicationContext)
  private val bounds = RectF()
  private val paint = Paint(Paint.FILTER_BITMAP_FLAG)
  private var bitmap: Bitmap? = null
  private data class RequestKey(val url: String, val contain: Boolean, val decode: ArtworkDecode)
  private var current: RequestKey? = null
  private val target = object : CustomTarget<Bitmap>() {
    override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) {
      bitmap = resource
      invalidate()
    }
    override fun onLoadFailed(errorDrawable: Drawable?) {
      bitmap = null
      invalidate()
    }

    override fun onLoadCleared(placeholder: Drawable?) {
      bitmap = null
      invalidate()
    }
  }

  private val requestListener = object : RequestListener<Bitmap> {
    override fun onLoadFailed(e: GlideException?, model: Any?, target: Target<Bitmap>, isFirstResource: Boolean): Boolean {
      val failedUri = (model as? GlideUrl)?.toStringUrl() ?: return false
      if (current?.url != failedUri) return true
      // Leave Glide's callback before JS can update or remove the tile.
      post {
        if (current?.url == failedUri) onLoadError(mapOf("uri" to failedUri))
      }
      return false
    }

    override fun onResourceReady(resource: Bitmap, model: Any, target: Target<Bitmap>, dataSource: DataSource, isFirstResource: Boolean): Boolean = false
  }

  private companion object { var limited = false }

  init {
    // Only the lite host mounts this view. LOW halves Glide's device-derived
    // limits for both the decoded resource cache and reusable bitmap pool.
    if (!limited) {
      Glide.get(context).setMemoryCategory(MemoryCategory.LOW)
      limited = true
      warmShelfPaint()
    }
    setWillNotDraw(false)
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    refresh()
  }

  override fun onDetachedFromWindow() {
    current = null
    manager.clear(target)
    super.onDetachedFromWindow()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) {
    super.onSizeChanged(w, h, oldw, oldh)
    refresh()
  }

  fun refresh() {
    val url = uri
    if (!isAttachedToWindow || width <= 0 || height <= 0 || url.isNullOrEmpty()) {
      if (current != null) manager.clear(target)
      current = null
      return
    }
    val distant = (resources.configuration.uiMode and Configuration.UI_MODE_TYPE_MASK) == Configuration.UI_MODE_TYPE_TELEVISION
    val decode = artworkDecode(width, height, cornerRadius, resources.displayMetrics.density, distant)
    val key = RequestKey(url, contain, decode)
    if (key == current) return
    current = key
    val request = manager.asBitmap().load(GlideUrl(url)).override(decode.width, decode.height).listener(requestListener)
    // Crop first so rounding survives at the final bitmap edges. HWUI only
    // sees drawBitmap, including on the first frame of a newly visible row.
    val fit = if (contain) FitCenter() else CenterCrop()
    if (decode.radius > 0) request.transform(fit, RoundedCorners(decode.radius)).into(target)
    else request.transform(fit).into(target)
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val image = bitmap ?: return
    val w = width.toFloat()
    val h = height.toFloat()
    if (contain) {
      val scale = minOf(w / image.width, h / image.height)
      val left = (w - image.width * scale) / 2f
      val top = (h - image.height * scale) / 2f
      bounds.set(left, top, w - left, h - top)
    } else {
      bounds.set(0f, 0f, w, h)
    }
    canvas.drawBitmap(image, null, bounds, paint)
  }
}
