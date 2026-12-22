@file:Suppress("NOTHING_TO_INLINE")

package alphaTab.core.ecmaScript

import alphaTab.core.toDoubleOrNaN
import alphaTab.core.toIntOrNaN

internal class Number {

    companion object {
        const val POSITIVE_INFINITY: Double = Double.POSITIVE_INFINITY
        const val NEGATIVE_INFINITY: Double = Double.NEGATIVE_INFINITY
        const val MAX_SAFE_INTEGER: Double = 9007199254740991.0
        const val MIN_SAFE_INTEGER: Double = -9007199254740991.0
        const val NaN: Double = Double.NaN
        const val MAX_VALUE: Double = Double.MAX_VALUE
        const val MIN_VALUE: Double = java.lang.Double.MIN_VALUE

        inline fun isNaN(s: Double): Boolean {
            return s.isNaN()
        }

        inline fun isFinite(s: Double): Boolean {
            return s.isFinite()
        }

        inline fun isInteger(v: Double): Boolean {
            return v.isFinite() && kotlin.math.floor(v) == v
        }

        inline fun parseFloat(s: String): Double {
            return s.toDoubleOrNaN()
        }

        inline fun parseInt(s: String): Double {
            return s.toIntOrNaN(0.0)
        }

        inline fun parseInt(s: String, radix: Double): Double {
            return s.toIntOrNaN(radix)
        }

        inline fun parseInt(s: Char): Double {
            return parseInt(s.toString())
        }

        inline fun parseInt(s: Char, radix: Double): Double {
            return parseInt(s.toString(), radix)
        }
    }
}
