package app.ether.vela.artwork

import android.graphics.Bitmap
import android.graphics.HardwareRenderer
import android.graphics.Paint
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.media.ImageReader
import android.os.Build
import androidx.annotation.RequiresApi
import kotlin.concurrent.thread

// A software Canvas or a view outside the clip wouldn't issue GPU draws.
// HardwareRenderer shares the process RenderThread. Submit exactly one frame
// to a private surface and never wait for that frame on the UI thread.
internal fun warmShelfPaint() {
  if (Build.VERSION.SDK_INT < 29) return
  thread(name = "VelaShelfWarmup") {
    try {
      drawShelfSamples()
    } catch (_: RuntimeException) {
      // Offscreen rendering is optional on hosts with limited surface support.
    }
  }
}

@RequiresApi(29)
private fun drawShelfSamples() {
  ImageReader.newInstance(128, 64, PixelFormat.RGBA_8888, 2).use { output ->
    val renderer = HardwareRenderer()
    try {
      val root = RenderNode("Lite shelf")
      root.setPosition(0, 0, 128, 64)
      val canvas = root.beginRecording()
      val paint = Paint(Paint.FILTER_BITMAP_FLAG)
      val art = Bitmap.createBitmap(24, 36, Bitmap.Config.ARGB_8888)
      art.eraseColor(0xff777777.toInt())
      art.setPixel(0, 0, 0)
      // Ordinary, focused, in progress and played. All use the same bitmap shader.
      for (slot in 0..3) canvas.drawBitmap(art, 4f + slot * 32f, 22f, paint)
      paint.color = -1
      paint.style = Paint.Style.STROKE
      paint.strokeWidth = 2f
      canvas.drawRect(34f, 20f, 62f, 60f, paint)
      paint.style = Paint.Style.FILL
      canvas.drawRect(70f, 53f, 85f, 56f, paint)
      canvas.drawRect(109f, 24f, 122f, 37f, paint)
      paint.isAntiAlias = true
      paint.textSize = 14f
      canvas.drawText("Home", 4f, 15f, paint)
      paint.color = 0xff000000.toInt()
      canvas.drawText("✓", 110f, 36f, paint)
      root.endRecording()
      renderer.setContentRoot(root)
      renderer.setSurface(output.surface)
      renderer.createRenderRequest().setWaitForPresent(true).syncAndDraw()
      output.acquireLatestImage()?.close()
    } finally {
      renderer.destroy()
    }
  }
}
