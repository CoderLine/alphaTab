@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer

private val EMPTY = FloatArray(0)

/**
 * Typed array over either a private [FloatArray] or, when constructed from an [ArrayBuffer],
 * directly over the shared bytes of that buffer (little endian).
 *
 * The element accessors of this class only read the array: a view of an [ArrayBuffer] is a
 * [View], which overrides them. While a process has created no [View], the JIT sees a single
 * implementation of each accessor and inlines it without a type check.
 */
@Suppress("NOTHING_TO_INLINE")
public open class Float32Array : Iterable<Float> {
    public companion object {
        public fun from(values: Iterable<Double>): Float32Array {
            return Float32Array(values)
        }

        public operator fun invoke(buffer: UByteArray): Float32Array =
            invoke(buffer, 0.0, (buffer.size / 4).toDouble())

        public operator fun invoke(buffer: UByteArray, byteOffset: Double): Float32Array =
            invoke(buffer, byteOffset, ((buffer.size - byteOffset.toInt()) / 4).toDouble())

        public operator fun invoke(buffer: UByteArray, byteOffset: Double, length: Double): Float32Array {
            if (byteOffset < 0 || byteOffset.toInt() % 4 != 0) {
                throw RangeError("start offset of Float32Array should be a multiple of 4")
            }
            if (length < 0 || byteOffset.toInt() + length.toInt() * 4 > buffer.size) {
                throw RangeError("Invalid typed array length: " + length.toInt())
            }
            val elements = ByteBuffer.wrap(buffer.asByteArray(), byteOffset.toInt(), length.toInt() * 4)
                .slice()
                .order(ByteOrder.LITTLE_ENDIAN)
                .asFloatBuffer()
            return View(buffer, byteOffset.toInt(), length.toInt(), elements)
        }
    }

    private class View(buffer: UByteArray, byteOffset: Int, length: Int, private val elements: FloatBuffer) :
        Float32Array(buffer, byteOffset, length, elements) {
        override fun getAt(idx: Int): Float = elements.get(idx)

        override fun setAt(idx: Int, value: Float) {
            elements.put(idx, value)
        }

        override operator fun get(idx: Int): Double = elements.get(idx).toDouble()

        override operator fun set(idx: Int, value: Double) {
            elements.put(idx, value.toFloat())
        }
    }

    public fun every(predicate: (Double) -> Boolean): Boolean {
        for (v in this) {
            if (!predicate(v.toDouble())) {
                return false
            }
        }
        return true
    }

    public fun some(predicate: (Double) -> Boolean): Boolean {
        for (v in this) {
            if (predicate(v.toDouble())) {
                return true
            }
        }
        return false
    }

    public fun reduce(func: (Double, Double) -> Double, initialValue: Double): Double {
        var accumulator = initialValue
        for (v in this) {
            accumulator = func(accumulator, v.toDouble())
        }
        return accumulator
    }

    /** The elements unless this is a view of an [ArrayBuffer], then empty. */
    private val _array: FloatArray

    /** The elements of an [ArrayBuffer] view, `null` otherwise. */
    private val _view: FloatBuffer?
    private val _buffer: UByteArray?
    private val _offset: Int
    private val _offsetBytes: Int
    private val _length: Int

    public val length: Double
        get() = _length.toDouble()

    /**
     * The backing array. Views and buffer-aliasing arrays return a snapshot copy.
     */
    public val data: FloatArray
        get() {
            val array = _array
            if (_view == null && _offset == 0 && _length == array.size) {
                return array
            }
            return toTypedArray()
        }

    internal val buffer: ArrayBuffer
        get() {
            val buffer = _buffer
            if (buffer != null) {
                return buffer
            }
            val bytes = ByteBuffer.allocate(_length * 4).order(ByteOrder.LITTLE_ENDIAN)
            bytes.asFloatBuffer().put(_array, _offset, _length)
            return bytes.array().asUByteArray()
        }

    internal val byteOffset: Double
        get() = _offsetBytes.toDouble()
    internal val byteLength: Double
        get() = (_length * 4).toDouble()

    public constructor(size: Double) {
        _length = size.toInt()
        _array = FloatArray(_length)
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    public constructor(x: FloatArray) {
        _array = x
        _length = x.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    internal constructor(x: Iterable<Double>) {
        val array = x.map { value -> value.toFloat() }.toFloatArray()
        _array = array
        _length = array.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    private constructor(array: FloatArray, offset: Int, length: Int) {
        _array = array
        _offset = offset
        _length = length
        _view = null
        _buffer = null
        _offsetBytes = 0
    }

    private constructor(buffer: UByteArray, byteOffset: Int, length: Int, view: FloatBuffer) {
        _array = EMPTY
        _buffer = buffer
        _offset = 0
        _offsetBytes = byteOffset
        _length = length
        _view = view
    }

    /** The length as an `Int`, read by transpiled code that indexes with `Int` values. */
    internal val intLength: Int
        get() = _length

    /** The element at `idx` in its own type; used by transpiled code with an `Int` index. */
    internal open fun getAt(idx: Int): Float = _array[_offset + idx]

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal open fun setAt(idx: Int, value: Float) {
        _array[_offset + idx] = value
    }

    public inline operator fun get(idx: Double): Double {
        return get(idx.toInt())
    }

    public inline operator fun set(idx: Double, value: Double) {
        set(idx.toInt(), value)
    }

    public open operator fun get(idx: Int): Double = _array[_offset + idx].toDouble()

    public open operator fun set(idx: Int, value: Double) {
        _array[_offset + idx] = value.toFloat()
    }

    private fun toTypedArray(): FloatArray {
        val result = FloatArray(_length)
        val source = _view
        if (source == null) {
            _array.copyInto(result, 0, _offset, _offset + _length)
        } else {
            val view = source.duplicate()
            (view as java.nio.Buffer).position(0)
            view.get(result, 0, _length)
        }
        return result
    }

    override fun iterator(): FloatIterator {
        val self = this
        return object : FloatIterator() {
            private var index = 0
            override fun hasNext() = index < self._length
            override fun nextFloat(): Float {
                return self.getAt(index++)
            }
        }
    }

    private fun resolve(index: Double): Int {
        if (index.isNaN()) {
            return 0
        }
        if (index < 0) {
            return maxOf(index.toInt() + _length, 0)
        }
        return minOf(index, _length.toDouble()).toInt()
    }

    /** A view over the same storage. */
    public fun subarray(begin: Double, end: Double): Float32Array {
        val s = resolve(begin)
        val e = resolve(end)
        val count = maxOf(e - s, 0)
        val source = _view ?: return Float32Array(_array, _offset + s, count)
        val view = source.duplicate()
        (view as java.nio.Buffer).position(s)
        (view as java.nio.Buffer).limit(s + count)
        return View(_buffer!!, _offsetBytes + s * 4, count, view.slice())
    }

    public fun subarray(begin: Double): Float32Array {
        return subarray(begin, length)
    }

    /** A copy of the range. */
    public fun slice(begin: Double, end: Double): Float32Array {
        val s = resolve(begin)
        val e = resolve(end)
        return Float32Array(subarray(s.toDouble(), maxOf(e, s).toDouble()).toTypedArray())
    }

    public fun slice(begin: Double): Float32Array {
        return slice(begin, length)
    }

    public fun slice(): Float32Array {
        return slice(0.0, length)
    }

    public fun set(source: Float32Array, offset: Double = 0.0) {
        val start = offset.toInt()
        if (start < 0 || start + source._length > _length) {
            throw RangeError("offset is out of bounds")
        }
        val target = _view
        if (target == null && source._view == null) {
            source._array.copyInto(_array, _offset + start, source._offset, source._offset + source._length)
            return
        }
        val values = source.toTypedArray()
        if (target == null) {
            values.copyInto(_array, _offset + start)
        } else {
            val view = target.duplicate()
            (view as java.nio.Buffer).position(start)
            view.put(values)
        }
    }

    public fun fill(value: Double, start: Double, end: Double): Float32Array {
        val s = resolve(start)
        val e = resolve(end)
        val typed = value.toFloat()
        val view = _view
        if (view == null) {
            _array.fill(typed, _offset + s, _offset + maxOf(e, s))
        } else {
            for (i in s until e) {
                view.put(i, typed)
            }
        }
        return this
    }

    public fun fill(value: Double, start: Double): Float32Array {
        return fill(value, start, length)
    }

    public fun fill(value: Double): Float32Array {
        return fill(value, 0.0, length)
    }
}
