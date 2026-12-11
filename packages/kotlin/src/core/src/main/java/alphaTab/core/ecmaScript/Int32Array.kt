@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.IntBuffer

/**
 * Typed array over either a private [IntArray] or, when constructed from an [ArrayBuffer],
 * directly over the shared bytes of that buffer (little endian).
 */
@Suppress("NOTHING_TO_INLINE")
public class Int32Array : Iterable<Int> {
    public companion object {
        public fun from(values: Iterable<Double>): Int32Array {
            return Int32Array(values)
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

    private val _array: IntArray?
    private val _view: IntBuffer?
    private val _buffer: UByteArray?
    private val _offset: Int
    private val _offsetBytes: Int
    private val _length: Int

    public val length: Double
        get() = _length.toDouble()

    /**
     * The backing array. Views and buffer-aliasing arrays return a snapshot copy.
     */
    public val data: IntArray
        get() {
            val array = _array
            if (array != null && _offset == 0 && _length == array.size) {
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
            bytes.asIntBuffer().put(_array!!, _offset, _length)
            return bytes.array().asUByteArray()
        }

    internal val byteOffset: Double
        get() = _offsetBytes.toDouble()
    internal val byteLength: Double
        get() = (_length * 4).toDouble()

    public constructor(size: Double) {
        _length = size.toInt()
        _array = IntArray(_length)
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    public constructor(x: IntArray) {
        _array = x
        _length = x.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    internal constructor(x: Iterable<Double>) {
        val array = x.map { value -> value.toLong().toInt() }.toIntArray()
        _array = array
        _length = array.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    public constructor(buffer: UByteArray) : this(buffer, 0.0, (buffer.size / 4).toDouble())

    public constructor(buffer: UByteArray, byteOffset: Double) :
        this(buffer, byteOffset, ((buffer.size - byteOffset.toInt()) / 4).toDouble())

    public constructor(buffer: UByteArray, byteOffset: Double, length: Double) {
        if (byteOffset < 0 || byteOffset.toInt() % 4 != 0) {
            throw RangeError("start offset of Int32Array should be a multiple of 4")
        }
        if (length < 0 || byteOffset.toInt() + length.toInt() * 4 > buffer.size) {
            throw RangeError("Invalid typed array length: " + length.toInt())
        }
        _length = length.toInt()
        _array = null
        _buffer = buffer
        _offset = 0
        _offsetBytes = byteOffset.toInt()
        _view = ByteBuffer.wrap(buffer.asByteArray(), byteOffset.toInt(), _length * 4)
            .slice()
            .order(ByteOrder.LITTLE_ENDIAN)
            .asIntBuffer()
    }

    private constructor(array: IntArray, offset: Int, length: Int) {
        _array = array
        _offset = offset
        _length = length
        _view = null
        _buffer = null
        _offsetBytes = 0
    }

    private constructor(buffer: UByteArray, byteOffset: Int, length: Int, view: IntBuffer) {
        _array = null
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
    internal fun getAt(idx: Int): Int {
        val array = _array
        return if (array != null) array[_offset + idx] else _view!!.get(idx)
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: Int) {
        val array = _array
        if (array != null) {
            array[_offset + idx] = value
        } else {
            _view!!.put(idx, value)
        }
    }

    public inline operator fun get(idx: Double): Double {
        return get(idx.toInt())
    }

    public inline operator fun set(idx: Double, value: Double) {
        set(idx.toInt(), value)
    }

    public operator fun get(idx: Int): Double {
        val array = _array
        return if (array != null) array[_offset + idx].toDouble() else _view!!.get(idx).toDouble()
    }

    public operator fun set(idx: Int, value: Double) {
        val array = _array
        if (array != null) {
            array[_offset + idx] = value.toLong().toInt()
        } else {
            _view!!.put(idx, value.toLong().toInt())
        }
    }

    private fun toTypedArray(): IntArray {
        val result = IntArray(_length)
        val array = _array
        if (array != null) {
            array.copyInto(result, 0, _offset, _offset + _length)
        } else {
            val view = _view!!.duplicate()
            (view as java.nio.Buffer).position(0)
            view.get(result, 0, _length)
        }
        return result
    }

    override fun iterator(): IntIterator {
        val self = this
        return object : IntIterator() {
            private var index = 0
            override fun hasNext() = index < self._length
            override fun nextInt(): Int {
                val i = index++
                val array = self._array
                return if (array != null) array[self._offset + i] else self._view!!.get(i)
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
    public fun subarray(begin: Double, end: Double): Int32Array {
        val s = resolve(begin)
        val e = resolve(end)
        val count = maxOf(e - s, 0)
        val array = _array
        if (array != null) {
            return Int32Array(array, _offset + s, count)
        }
        val view = _view!!.duplicate()
        (view as java.nio.Buffer).position(s)
        (view as java.nio.Buffer).limit(s + count)
        return Int32Array(_buffer!!, _offsetBytes + s * 4, count, view.slice())
    }

    public fun subarray(begin: Double): Int32Array {
        return subarray(begin, length)
    }

    /** A copy of the range. */
    public fun slice(begin: Double, end: Double): Int32Array {
        val s = resolve(begin)
        val e = resolve(end)
        return Int32Array(subarray(s.toDouble(), maxOf(e, s).toDouble()).toTypedArray())
    }

    public fun slice(begin: Double): Int32Array {
        return slice(begin, length)
    }

    public fun slice(): Int32Array {
        return slice(0.0, length)
    }

    public fun set(source: Int32Array, offset: Double = 0.0) {
        val start = offset.toInt()
        if (start < 0 || start + source._length > _length) {
            throw RangeError("offset is out of bounds")
        }
        val array = _array
        val sourceArray = source._array
        if (array != null && sourceArray != null) {
            sourceArray.copyInto(array, _offset + start, source._offset, source._offset + source._length)
            return
        }
        val values = source.toTypedArray()
        if (array != null) {
            values.copyInto(array, _offset + start)
        } else {
            val view = _view!!.duplicate()
            (view as java.nio.Buffer).position(start)
            view.put(values)
        }
    }

    public fun fill(value: Double, start: Double, end: Double): Int32Array {
        val s = resolve(start)
        val e = resolve(end)
        val typed = value.toLong().toInt()
        val array = _array
        if (array != null) {
            array.fill(typed, _offset + s, _offset + maxOf(e, s))
        } else {
            for (i in s until e) {
                _view!!.put(i, typed)
            }
        }
        return this
    }

    public fun fill(value: Double, start: Double): Int32Array {
        return fill(value, start, length)
    }

    public fun fill(value: Double): Int32Array {
        return fill(value, 0.0, length)
    }

    public fun fill(value: Int): Int32Array {
        return fill(value.toDouble(), 0.0, length)
    }

    public operator fun set(idx: Int, value: Int) {
        set(idx, value.toDouble())
    }
}
