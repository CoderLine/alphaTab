package alphaTab.core.ecmaScript

import alphaTab.core.Numbers
import kotlin.math.pow

internal class Math {
    companion object {
        public const val PI: Double = kotlin.math.PI
        public const val SQRT2: Double = 1.4142135623730951;
        public const val SQRT1_2: Double = 0.7071067811865476;
        public const val LN2: Double = 0.6931471805599453
        public const val LN10: Double = 2.302585092994046
        /** 32-bit integer multiplication with ToInt32 operands and a wrapped result. */
        public fun imul(a: Double, b: Double): Double {
            return (Numbers.toInt32(a) * Numbers.toInt32(b)).toDouble()
        }

        public fun trunc(x: Double): Double {
            return kotlin.math.truncate(x)
        }

        /** Rounds to the nearest single-precision value. */
        public fun fround(x: Double): Double {
            return x.toFloat().toDouble()
        }

        public fun log10(x: Double): Double {
            return kotlin.math.log10(x)
        }

        public fun round(x: Double): Double {
            return Numbers.round(x)
        }

        public fun exp(x: Double): Double {
            return kotlin.math.exp(x)
        }

        public fun tan(x: Double): Double {
            return kotlin.math.tan(x)
        }

        public fun ceil(x: Double): Double {
            return kotlin.math.ceil(x)
        }

        public fun asin(x: Double): Double {
            return kotlin.math.asin(x)
        }

        public fun sqrt(x: Double): Double {
            return kotlin.math.sqrt(x)
        }

        public fun log(x: Double): Double {
            return kotlin.math.ln(x)
        }

        public fun sin(x: Double): Double {
            return kotlin.math.sin(x)
        }

        public fun pow(b: Double, e: Double): Double {
            return b.pow(e)
        }

        public fun abs(x: Double): Double {
            return kotlin.math.abs(x)
        }

        public fun floor(x: Double): Double {
            return kotlin.math.floor(x)
        }

        public fun log2(x: Double): Double {
            return kotlin.math.log2(x)
        }

        public fun min(a: Double, b: Double): Double {
            return kotlin.math.min(a, b)
        }

        public fun min(a: Double, b: Double, c: Double): Double {
            return kotlin.math.min(kotlin.math.min(a, b), c);
        }

        public fun max(a: Double, b: Double): Double {
            return kotlin.math.max(a, b)
        }

        public fun max(a: Double, b: Double, c: Double): Double {
            return kotlin.math.max(kotlin.math.max(a, b), c);
        }

        public fun max(vararg v: Double): Double {
            return v.fold(Double.NEGATIVE_INFINITY) { a, b -> kotlin.math.max(a, b) }
        }

        public fun min(vararg v: Double): Double {
            return v.fold(Double.POSITIVE_INFINITY) { a, b -> kotlin.math.min(a, b) }
        }

        public fun random(): Double {
            return kotlin.random.Random.nextDouble()
        }

        public fun cos(d: Double): Double {
            return kotlin.math.cos(d);
        }

        public fun atan(d: Double): Double {
            return kotlin.math.atan(d);
        }

        public fun atan2(x: Double, y: Double): Double {
            return kotlin.math.atan2(x, y);
        }
    }
}
