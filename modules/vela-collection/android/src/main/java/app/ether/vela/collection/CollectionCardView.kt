package app.ether.vela.collection

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Rect
import android.graphics.RectF
import android.graphics.drawable.Drawable
import android.view.KeyEvent
import android.view.View
import android.view.accessibility.AccessibilityNodeInfo
import com.bumptech.glide.Glide
import com.bumptech.glide.load.model.GlideUrl
import com.bumptech.glide.load.model.LazyHeaders
import com.bumptech.glide.request.target.CustomTarget
import com.bumptech.glide.request.transition.Transition
import kotlin.math.roundToInt

internal class CollectionCardView(private val collection: VelaCollectionView) : View(collection.context) {
  var position: Position? = null
    private set
  var card: Card? = null
    private set
  private var rest: CardDrawing.Scene? = null
  private var focus: CardDrawing.Scene? = null
  private var lift: CardDrawing.Lift? = null
  private val targets = mutableListOf<CustomTarget<Bitmap>>()
  private val images = mutableMapOf<ImageKey, MutableList<CardDrawing.Layer>>()
  private val placeholder = Paint(Paint.ANTI_ALIAS_FLAG)
  private val shape = RectF()
  private var radius = 0f

  private data class ImageKey(val uri: String, val headers: String?, val width: Int, val height: Int, val fit: String)

  init {
    setTag(com.facebook.react.R.id.view_tag_native_id, "vela-native-collection-card")
    isFocusable = true
    isClickable = true
    isLongClickable = true
    defaultFocusHighlightEnabledCompat()
    importantForAccessibility = IMPORTANT_FOR_ACCESSIBILITY_YES
    setOnClickListener { collection.press(this, false) }
    setOnLongClickListener { collection.press(this, true) }
  }

  private fun defaultFocusHighlightEnabledCompat() {
    if (android.os.Build.VERSION.SDK_INT >= 26) defaultFocusHighlightEnabled = false
  }

  fun bind(next: Position, item: Card?) {
    if (position == next && card === item) return
    position = next
    card = item
    contentDescription = item?.label
    importantForAccessibility = if (item == null) IMPORTANT_FOR_ACCESSIBILITY_NO else IMPORTANT_FOR_ACCESSIBILITY_YES
    setTag(com.facebook.react.R.id.react_test_id, item?.testId)
    rebuild()
    if (isFocused) collection.focused(this)
  }

  fun clear() {
    position = null
    card = null
    cancelImages()
    rest = null
    focus = null
    lift = null
    updatePose(false)
  }

  override fun onInitializeAccessibilityNodeInfo(info: AccessibilityNodeInfo) {
    super.onInitializeAccessibilityNodeInfo(info)
    info.className = "android.widget.Button"
  }

  private fun rebuild() {
    cancelImages()
    shape.set(0f, 0f, width.toFloat(), height.toFloat())
    radius = collection.pixels(collection.placeholder.float("borderRadius")).toFloat()
    placeholder.color = collection.drawing.colour(collection.placeholder.optString("backgroundColor"))
    val item = card
    rest = if (item != null && width > 0 && height > 0)
      collection.drawing.scene(item.rest, shape.width(), shape.height(), collection.rtl) else null
    focus = if (width > 0 && height > 0) item?.focused?.let {
      collection.drawing.scene(it, shape.width(), shape.height(), collection.rtl)
    } else null
    lift = collection.drawing.lift(rest, focus)
    updatePose(isFocused)
    if (isAttachedToWindow) loadImages()
    invalidate()
  }

  override fun onSizeChanged(w: Int, h: Int, oldw: Int, oldh: Int) = rebuild()

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    loadImages()
  }

  override fun onDetachedFromWindow() {
    cancelImages()
    super.onDetachedFromWindow()
  }

  private fun cancelImages() {
    if (targets.isEmpty()) return
    val requests = Glide.with(context.applicationContext)
    for (target in targets) requests.clear(target)
    targets.clear()
    images.clear()
  }

  private fun loadImages() {
    if (targets.isNotEmpty()) return
    fun collect(scene: CardDrawing.Scene?) {
      if (scene == null) return
      for (layer in scene.images) {
        val draw = layer.spec
        val width = layer.imageBounds.width().roundToInt()
        val height = layer.imageBounds.height().roundToInt()
        if (draw.uri.isNotEmpty() && width > 0 && height > 0) {
          val key = ImageKey(draw.uri, draw.headers?.toString(), width, height, draw.fit)
          images.getOrPut(key) { mutableListOf() }.add(layer)
        }
        collect(layer.fallback)
      }
    }
    collect(rest)
    collect(focus)
    if (images.isEmpty()) return
    val requests = Glide.with(context.applicationContext)
    for ((key, layers) in images) {
      val headers = layers.first().spec.headers
      val source = if (headers != null && (key.uri.startsWith("https://") || key.uri.startsWith("http://"))) {
        val builder = LazyHeaders.Builder()
        for (name in headers.keys()) builder.addHeader(name, headers.getString(name))
        GlideUrl(key.uri, builder.build())
      } else key.uri
      val target = object : CustomTarget<Bitmap>(key.width, key.height) {
        override fun onResourceReady(resource: Bitmap, transition: Transition<in Bitmap>?) {
          for (layer in layers) {
            layer.bitmap = resource
            layer.loaded = true
            if (key.fit == "contain" || key.fit == "scale-down" || key.fit == "none") {
              val scale = minOf(key.width.toFloat() / resource.width, key.height.toFloat() / resource.height)
                .let { if (key.fit == "contain") it else minOf(1f, it) }
              val bounds = layer.imageBounds
              val dx = (key.width - resource.width * scale) / 2f
              val dy = (key.height - resource.height * scale) / 2f
              bounds.inset(dx, dy)
            }
          }
          invalidate()
        }
        override fun onLoadCleared(placeholder: Drawable?) {
          for (layer in layers) {
            layer.bitmap = null
            layer.loaded = false
            layer.imageBounds.set(layer.bounds)
            val inset = collection.pixels(layer.spec.inset).toFloat()
            layer.imageBounds.inset(minOf(inset, layer.bounds.width() / 2), minOf(inset, layer.bounds.height() / 2))
          }
          invalidate()
        }
      }
      targets.add(target)
      val request = requests.asBitmap().load(source).override(key.width, key.height)
      when (key.fit) {
        "cover" -> request.centerCrop()
        "contain", "scale-down" -> request.fitCenter()
        else -> request.dontTransform()
      }.into(target)
    }
  }

  override fun onFocusChanged(gain: Boolean, direction: Int, previous: Rect?) {
    super.onFocusChanged(gain, direction, previous)
    updatePose(gain)
    if (gain) collection.focused(this)
    invalidate()
  }

  private fun updatePose(focused: Boolean) {
    val pose = lift.takeIf { focused }
    scaleX = pose?.scaleX ?: 1f
    scaleY = pose?.scaleY ?: 1f
    translationX = pose?.x ?: 0f
    translationY = pose?.y ?: 0f
    translationZ = if (focused) collection.pixels(8f).toFloat() else 0f
  }

  override fun onKeyDown(keyCode: Int, event: KeyEvent): Boolean =
    collection.cardKey(this, event) || super.onKeyDown(keyCode, event)

  override fun onKeyUp(keyCode: Int, event: KeyEvent): Boolean =
    collection.cardKey(this, event) || super.onKeyUp(keyCode, event)

  override fun onDraw(canvas: Canvas) {
    val scene = if (isFocused) focus ?: rest else rest
    if (scene == null) canvas.drawRoundRect(shape, radius, radius, placeholder)
    else collection.drawing.paint(canvas, scene)
    if (isFocused) collection.drawn()
  }
}
