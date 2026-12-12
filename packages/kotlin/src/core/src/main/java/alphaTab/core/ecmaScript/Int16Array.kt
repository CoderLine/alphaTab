@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.ShortBuffer

private val EMPTY = ShortArray(0)

/**
 * Typed array over either a private [ShortArray] or, when constructed from an [ArrayBuffer],
 * directly over the shared bytes of that buffer (little endian).
 *
 * Unlike [Float32Array], views are no subclass: every SoundFont load creates one over the `smpl`
 * chunk, which would end the single implementation of the accessors. They branch on the view
 * instead and stay within the 35 bytecode bytes up to which C1 inlines a call.
 */
@Suppress("NOTHING_TO_INLINE")
public class Int16Array : Iterable<Short> {
    public companion object {
        public fun from(values: Iterable<Double>): Int16Array {
            return Int16Array(values)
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
    private val _array: ShortArray

    /** The elements of an [ArrayBuffer] view, `null` otherwise. */
    private val _view: ShortBuffer?
    private val _buffer: UByteArray?
    private val _offset: Int
    private val _offsetBytes: Int
    private val _length: Int

    public val length: Double
        get() = _length.toDouble()

    /**
     * The backing array. Views and buffer-aliasing arrays return a snapshot copy.
     */
    public val data: ShortArray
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
            val bytes = ByteBuffer.allocate(_length * 2).order(ByteOrder.LITTLE_ENDIAN)
            bytes.asShortBuffer().put(_array, _offset, _length)
            return bytes.array().asUByteArray()
        }

    internal val byteOffset: Double
        get() = _offsetBytes.toDouble()
    internal val byteLength: Double
        get() = (_length * 2).toDouble()

    public constructor(size: Double) {
        _length = size.toInt()
        _array = ShortArray(_length)
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    public constructor(x: ShortArray) {
        _array = x
        _length = x.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    internal constructor(x: Iterable<Double>) {
        val array = x.map { value -> value.toLong().toShort() }.toShortArray()
        _array = array
        _length = array.size
        _view = null
        _buffer = null
        _offset = 0
        _offsetBytes = 0
    }

    public constructor(buffer: UByteArray) : this(buffer, 0.0, (buffer.size / 2).toDouble())

    public constructor(buffer: UByteArray, byteOffset: Double) :
        this(buffer, byteOffset, ((buffer.size - byteOffset.toInt()) / 2).toDouble())

    public constructor(buffer: UByteArray, byteOffset: Double, length: Double) {
        if (byteOffset < 0 || byteOffset.toInt() % 2 != 0) {
            throw RangeError("start offset of Int16Array should be a multiple of 2")
        }
        if (length < 0 || byteOffset.toInt() + length.toInt() * 2 > buffer.size) {
            throw RangeError("Invalid typed array length: " + length.toInt())
        }
        _length = length.toInt()
        _array = EMPTY
        _buffer = buffer
        _offset = 0
        _offsetBytes = byteOffset.toInt()
        _view = ByteBuffer.wrap(buffer.asByteArray(), byteOffset.toInt(), _length * 2)
            .slice()
            .order(ByteOrder.LITTLE_ENDIAN)
            .asShortBuffer()
    }

    private constructor(array: ShortArray, offset: Int, length: Int) {
        _array = array
        _offset = offset
        _length = length
        _view = null
        _buffer = null
        _offsetBytes = 0
    }

    private constructor(buffer: UByteArray, byteOffset: Int, length: Int, view: ShortBuffer) {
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
    internal fun getAt(idx: Int): Short {
        return if (_view == null) _array[_offset + idx] else _view.get(idx)
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: Short) {
        if (_view == null) {
            _array[_offset + idx] = value
        } else {
            viewSet(idx, value)
        }
    }

    public inline operator fun get(idx: Double): Double {
        return get(idx.toInt())
    }

    public inline operator fun set(idx: Double, value: Double) {
        set(idx.toInt(), value)
    }

    public operator fun get(idx: Int): Double {
        return if (_view == null) _array[_offset + idx].toDouble() else _view.get(idx).toDouble()
    }

    public operator fun set(idx: Int, value: Double) {
        if (_view == null) {
            _array[_offset + idx] = value.toLong().toShort()
        } else {
            viewSet(idx, value.toLong().toShort())
        }
    }

    /** Out of line, keeping the store accessors small. */
    private fun viewSet(idx: Int, value: Short) {
        _view!!.put(idx, value)
    }

    private fun toTypedArray(): ShortArray {
        val result = ShortArray(_length)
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

    override fun iterator(): ShortIterator {
        val self = this
        return object : ShortIterator() {
            private var index = 0
            override fun hasNext() = index < self._length
            override fun nextShort(): Short {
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
    public fun subarray(begin: Double, end: Double): Int16Array {
        val s = resolve(begin)
        val e = resolve(end)
        val count = maxOf(e - s, 0)
        val source = _view ?: return Int16Array(_array, _offset + s, count)
        val view = source.duplicate()
        (view as java.nio.Buffer).position(s)
        (view as java.nio.Buffer).limit(s + count)
        return Int16Array(_buffer!!, _offsetBytes + s * 2, count, view.slice())
    }

    public fun subarray(begin: Double): Int16Array {
        return subarray(begin, length)
    }

    /** A copy of the range. */
    public fun slice(begin: Double, end: Double): Int16Array {
        val s = resolve(begin)
        val e = resolve(end)
        return Int16Array(subarray(s.toDouble(), maxOf(e, s).toDouble()).toTypedArray())
    }

    public fun slice(begin: Double): Int16Array {
        return slice(begin, length)
    }

    public fun slice(): Int16Array {
        return slice(0.0, length)
    }

    public fun set(source: Int16Array, offset: Double = 0.0) {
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

    public fun fill(value: Double, start: Double, end: Double): Int16Array {
        val s = resolve(start)
        val e = resolve(end)
        val typed = value.toLong().toShort()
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

    public fun fill(value: Double, start: Double): Int16Array {
        return fill(value, start, length)
    }

    public fun fill(value: Double): Int16Array {
        return fill(value, 0.0, length)
    }
}
