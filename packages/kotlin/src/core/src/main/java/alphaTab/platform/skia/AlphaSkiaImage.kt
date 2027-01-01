@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.skia

import alphaTab.core.ecmaScript.ArrayBuffer

public class AlphaSkiaImage internal constructor(internal val image: alphaTab.alphaSkia.AlphaSkiaImage) :
    AutoCloseable {
    companion object {
        internal fun decode(data: ArrayBuffer): AlphaSkiaImage? = decode(data.block.asUByteArray())

        fun decode(data: UByteArray): AlphaSkiaImage? {
            val inner = alphaTab.alphaSkia.AlphaSkiaImage.decode(data.asByteArray())
            return if (inner == null) null else AlphaSkiaImage(inner)
        }

        internal fun fromPixels(width: Double, height: Double, pixels: ArrayBuffer): AlphaSkiaImage? =
            fromPixels(width, height, pixels.block.asUByteArray())

        fun fromPixels(width: Double, height: Double, pixels: UByteArray): AlphaSkiaImage? {
            val inner = alphaTab.alphaSkia.AlphaSkiaImage.fromPixels(
                width.toInt(),
                height.toInt(),
                pixels.asByteArray()
            )
            return if (inner == null) null else AlphaSkiaImage(inner)
        }
    }

    val width: Double
        get() = this.image.width.toDouble()

    val height: Double
        get() = this.image.height.toDouble()

    override fun close() {
        this.image.close()
    }

    internal fun readPixelBuffer(): ArrayBuffer? = readPixels()?.let { ArrayBuffer(it.asByteArray()) }

    fun readPixels(): UByteArray? {
        return this.image.readPixels()?.asUByteArray()
    }

    internal fun toPngBuffer(): ArrayBuffer? = toPng()?.let { ArrayBuffer(it.asByteArray()) }

    fun toPng(): UByteArray? {
        return this.image.toPng()?.asUByteArray()
    }
}
