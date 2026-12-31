@file:Suppress("NOTHING_TO_INLINE")

package alphaTab.collections

import alphaTab.core.IAlphaTabEnum
import alphaTab.core.toInvariantString

internal object ItemsPartials {
    /** Two references to one method are one function in JavaScript, and texts and numbers are values. */
    fun isEqual(a: Any?, b: Any?): Boolean = when (a) {
        is Double -> b is Double && a == b
        is Float -> b is Float && a == b
        is String, is Number, is Boolean, is UByte, is UShort, is UInt, is Enum<*>, is Function<*> -> a == b
        else -> a === b
    }

    fun isSame(a: Any?, b: Any?): Boolean =
        isEqual(a, b) || (a is Double && a.isNaN() && b is Double && b.isNaN()) ||
            (a is Float && a.isNaN() && b is Float && b.isNaN())

    inline fun isEqual(a: Double, b: Double): Boolean = a == b
    inline fun isSame(a: Double, b: Double): Boolean = a == b || (a.isNaN() && b.isNaN())
    inline fun isEqual(a: Boolean, b: Boolean): Boolean = a == b
    inline fun isSame(a: Boolean, b: Boolean): Boolean = a == b

    inline fun hasUndefined(): Boolean = false

    fun toText(item: Any?): String = when (item) {
        null -> ""
        is Double -> item.toInvariantString()
        is Float -> item.toDouble().toInvariantString()
        is IAlphaTabEnum -> item.toInvariantString()
        else -> item.toString()
    }

    fun toText(item: Double): String = item.toInvariantString()

    fun joinTexts(texts: Array<String>, separator: String): String = texts.joinToString(separator)

    // inline: a function object would box every index and element
    inline fun <T> iterate(crossinline count: () -> Int, crossinline item: (Int) -> T): Iterator<T> = object : Iterator<T> {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun next() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Double): DoubleIterator = object : DoubleIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextDouble() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Float): FloatIterator = object : FloatIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextFloat() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Int): IntIterator = object : IntIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextInt() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Short): ShortIterator = object : ShortIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextShort() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Boolean): BooleanIterator = object : BooleanIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextBoolean() = item(_index++)
    }
}

internal object MapKeysPartials {
    private val zero: Any = 0.0

    // for a generic key the comparison would create an object and tell -0 from 0
    private fun isZero(key: Any?): Boolean = key is Double && key == 0.0

    @Suppress("UNCHECKED_CAST")
    fun <K> normalize(key: K): K = if (isZero(key)) zero as K else key

    /** The `hashCode` of an object of an app can change with its content, which must not hide the key. */
    fun hash(key: Any?): Int = when (key) {
        is String, is Number, is Boolean, is UByte, is UShort, is UInt, is Function<*> -> key.hashCode()
        else -> System.identityHashCode(key)
    } and 0x7fffffff

    inline fun normalize(key: Double): Double = key + 0.0
    inline fun hash(key: Double): Int = key.hashCode() and 0x7fffffff
}
