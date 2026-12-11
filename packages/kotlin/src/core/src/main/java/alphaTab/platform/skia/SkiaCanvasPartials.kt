@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.platform.skia

internal class SkiaCanvasPartials {
    companion object {
        @Suppress("UNUSED_PARAMETER")
        fun enable(musicFontData: alphaTab.core.ecmaScript.ArrayBuffer, alphaSkia: Any?) {
            SkiaCanvas.initializeMusicFont(AlphaSkiaTypeface.register(musicFontData)!!)
        }

        fun isAvailable(): Boolean {
            return alphaTab.alphaSkia.AlphaSkiaPlatform.isNativeLibLoaded()
        }

        fun resolvesFamily(family: String, isBold: Boolean, isItalic: Boolean): Boolean {
            val typeface = AlphaSkiaTypeface.create(family, isBold, isItalic) ?: return false
            return typeface.use { it.familyName.equals(family, ignoreCase = true) }
        }
    }
}
