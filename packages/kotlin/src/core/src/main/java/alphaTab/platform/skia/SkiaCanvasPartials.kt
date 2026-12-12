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
    }
}
