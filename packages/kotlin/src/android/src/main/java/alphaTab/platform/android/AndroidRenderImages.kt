@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.android

import alphaTab.platform.hosted.IRenderImageAdapter
import alphaTab.platform.skia.AlphaSkiaImage
import alphaTab.rendering.RenderFinishedEventArgs
import android.graphics.Bitmap
import android.graphics.Canvas
import androidx.annotation.RestrictTo
import java.nio.ByteBuffer

/**
 * The bitmap of a rendered partial and the raster density it was rendered at.
 * @since 1.10.0
 */
@RestrictTo(RestrictTo.Scope.LIBRARY_GROUP)
public class RenderedBitmap internal constructor(
    public val bitmap: Bitmap,
    public val renderScale: Float
)

/**
 * The rendered partials as the Android hosts draw them: the conversion of render results into
 * [RenderedBitmap]s, their release and their drawing. It is the image adapter of the Android
 * hosts; images of hidden partials are released at once.
 * @since 1.10.0
 */
@RestrictTo(RestrictTo.Scope.LIBRARY_GROUP)
public object AndroidRenderImages : IRenderImageAdapter {
    /**
     * Takes the raw result of [result] and returns its [RenderedBitmap], or `null` for results
     * that are no raster image (e.g. of the SVG engine), which are freed.
     */
    override fun create(result: RenderFinishedEventArgs): RenderedBitmap? {
        val raw = result.renderResult
        result.renderResult = null
        val bitmap = when (raw) {
            is Bitmap -> raw
            is AlphaSkiaImage -> raw.use { toBitmap(it) }
            else -> null
        } ?: return null
        return RenderedBitmap(bitmap, result.renderScale.toFloat())
    }

    /** Frees an image returned by [create]. */
    override fun release(image: Any?) {
        (image as? RenderedBitmap)?.bitmap?.recycle()
    }

    /** Frees the raw result of [result] which no host takes. */
    public fun discard(result: RenderFinishedEventArgs) {
        when (val raw = result.renderResult) {
            is Bitmap -> raw.recycle()
            is AutoCloseable -> raw.close()
        }
        result.renderResult = null
    }

    /**
     * Draws [image] at its own size at the placeholder bounds [left], [top], [width] and
     * [height] (device pixels). [coordinateScale] is the density of the host. A [isStale] image,
     * rendered at another density or for an older layout, is clipped to the bounds, so it never
     * covers other placeholders.
     */
    public fun draw(
        canvas: Canvas,
        image: Any?,
        left: Float,
        top: Float,
        width: Float,
        height: Float,
        coordinateScale: Float,
        isStale: Boolean
    ) {
        val rendered = image as? RenderedBitmap ?: return
        val bitmap = rendered.bitmap
        if (bitmap.isRecycled || rendered.renderScale <= 0f) {
            return
        }
        val factor = coordinateScale / rendered.renderScale
        canvas.save()
        if (isStale) {
            canvas.clipRect(left, top, left + width, top + height)
        }
        canvas.translate(left, top)
        if (factor != 1f) {
            canvas.scale(factor, factor)
        }
        canvas.drawBitmap(bitmap, 0f, 0f, null)
        canvas.restore()
    }

    private fun toBitmap(image: AlphaSkiaImage): Bitmap {
        val bitmap = Bitmap.createBitmap(image.width.toInt(), image.height.toInt(), Bitmap.Config.ARGB_8888)
        val pixels = image.readPixels()!!
        bitmap.copyPixelsFromBuffer(ByteBuffer.wrap(pixels.asByteArray()))
        return bitmap
    }
}
