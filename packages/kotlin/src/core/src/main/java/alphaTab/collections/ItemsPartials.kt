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
    inline fun isEqual(a: Float, b: Float): Boolean = a == b
    inline fun isSame(a: Float, b: Float): Boolean = a == b || (a.isNaN() && b.isNaN())
    inline fun isEqual(a: Int, b: Int): Boolean = a == b
    inline fun isSame(a: Int, b: Int): Boolean = a == b
    inline fun isEqual(a: Short, b: Short): Boolean = a == b
    inline fun isSame(a: Short, b: Short): Boolean = a == b
    inline fun isEqual(a: Byte, b: Byte): Boolean = a == b
    inline fun isSame(a: Byte, b: Byte): Boolean = a == b
    inline fun isEqual(a: Boolean, b: Boolean): Boolean = a == b
    inline fun isSame(a: Boolean, b: Boolean): Boolean = a == b
    inline fun isEqual(a: UByte, b: UByte): Boolean = a == b
    inline fun isSame(a: UByte, b: UByte): Boolean = a == b
    inline fun isEqual(a: UShort, b: UShort): Boolean = a == b
    inline fun isSame(a: UShort, b: UShort): Boolean = a == b
    inline fun isEqual(a: UInt, b: UInt): Boolean = a == b
    inline fun isSame(a: UInt, b: UInt): Boolean = a == b

    inline fun hasUndefined(): Boolean = false

    fun toText(item: Any?): String = when (item) {
        null -> ""
        is Double -> item.toInvariantString()
        is Float -> item.toDouble().toInvariantString()
        is IAlphaTabEnum -> item.toInvariantString()
        else -> item.toString()
    }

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

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Byte): ByteIterator = object : ByteIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextByte() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> Boolean): BooleanIterator = object : BooleanIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextBoolean() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> UByte): UByteIterator = object : UByteIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextUByte() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> UShort): UShortIterator = object : UShortIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextUShort() = item(_index++)
    }

    inline fun iterate(crossinline count: () -> Int, crossinline item: (Int) -> UInt): UIntIterator = object : UIntIterator() {
        private var _index = 0
        override fun hasNext() = _index < count()
        override fun nextUInt() = item(_index++)
    }
}

internal object MapKeysPartials {
    @Suppress("UNCHECKED_CAST")
    fun <K> normalize(key: K): K = if (key is Double) (key + 0.0) as K else key

    /** The `hashCode` of an object of an app can change with its content, which must not hide the key. */
    fun hash(key: Any?): Int = when (key) {
        is String, is Number, is Boolean, is UByte, is UShort, is UInt, is Function<*> -> key.hashCode()
        else -> System.identityHashCode(key)
    } and 0x7fffffff

    inline fun normalize(key: Double): Double = key + 0.0
    inline fun hash(key: Double): Int = key.hashCode() and 0x7fffffff
}
