package alphaTab.platform.svg

import alphaTab.Logger
import alphaTab.alphaSkia.AlphaSkiaCanvas
import alphaTab.alphaSkia.AlphaSkiaPlatform
import alphaTab.alphaSkia.AlphaSkiaTextAlign
import alphaTab.alphaSkia.AlphaSkiaTextBaseline
import alphaTab.alphaSkia.AlphaSkiaTextStyle
import alphaTab.collections.DoubleList
import alphaTab.core.ecmaScript.Float32Array
import alphaTab.core.ecmaScript.Uint8Array
import kotlin.contracts.ExperimentalContracts

internal class FontSizesPartials {
    companion object {
        @ExperimentalUnsignedTypes
        @ExperimentalContracts
        public fun generateFontLookup(family: String) {
            if (FontSizes.fontSizeLookupTables.has(family)) {
                return
            }

            val measureSize = FontSizes.measureSize.toFloat()

            val widths = DoubleList()
            val ascents = DoubleList()
            val descents = DoubleList()
            var fontAscent = 0.0
            var fontDescent = 0.0

            try {
                if(AlphaSkiaPlatform.isNativeLibLoaded()) {
                    AlphaSkiaCanvas().use { canvas ->
                        canvas.beginRender(10, 10)

                        AlphaSkiaTextStyle(arrayOf(family), 400, false).use { style ->
                            for (i in (FontSizes.ControlChars.toInt() until 255)) {
                                val s = i.toChar().toString()
                                canvas.measureText(
                                    s,
                                    style,
                                    measureSize,
                                    AlphaSkiaTextAlign.LEFT,
                                    AlphaSkiaTextBaseline.ALPHABETIC
                                ).use { metrics ->
                                    widths.push(metrics.width.toDouble())
                                    ascents.push(metrics.actualBoundingBoxAscent.toDouble())
                                    descents.push(metrics.actualBoundingBoxDescent.toDouble())
                                }
                            }
                            canvas.measureText(
                                "H",
                                style,
                                measureSize,
                                AlphaSkiaTextAlign.LEFT,
                                AlphaSkiaTextBaseline.ALPHABETIC
                            ).use { metrics ->
                                fontAscent = metrics.fontBoundingBoxAscent.toDouble()
                                fontDescent = metrics.fontBoundingBoxDescent.toDouble()
                            }
                        }

                        canvas.endRender().close()
                    }

                    FontSizes.fontSizeLookupTables.set(
                        family,
                        FontSizeDefinition(
                            Uint8Array(widths),
                            Float32Array(ascents),
                            Float32Array(descents),
                            fontAscent,
                            fontDescent
                        )
                    )
                } else {
                    Logger.warning("Rendering", "Generating font lookup before alphaSkia init, SVG sizes will be wrong")
                    FontSizes.fontSizeLookupTables.set(family, FontSizes.createFallbackDefinition())
                }
            } catch (e: Throwable) {
                Logger.error("Rendering", "Error while generating font lookup $e ${e.stackTraceToString()}")
                FontSizes.fontSizeLookupTables.set(family, FontSizes.createFallbackDefinition())
            }
        }
    }
}
