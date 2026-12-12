@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

// A function, not a constructor: on the JVM a ByteArray constructor clashes with the UByteArray one.
/**
 * Creates a [Uint8Array] wrapping [data] without copying it: changes to the array are visible
 * through the result and the other way around.
 */
public fun Uint8Array(data: ByteArray): Uint8Array = Uint8Array(data.asUByteArray())

@Suppress("NOTHING_TO_INLINE")
public class Uint8Array : Iterable<UByte> {
    public val buffer: ArrayBuffer

    /** The offset of element 0 in [buffer] as an `Int`. */
    @PublishedApi
    internal val intByteOffset: Int

    /** The length as an `Int`, read by transpiled code that indexes with `Int` values. */
    internal val intLength: Int

    public val length: Double
        get() = intLength.toDouble()
    public val byteOffset: Double
        get() = intByteOffset.toDouble()

    internal constructor(x: Iterable<Double>) {
        this.buffer = x.map { d -> d.toLong().toUByte() }.toUByteArray()
        this.intLength = this.buffer.size
        this.intByteOffset = 0
    }

    internal constructor(size: Double) {
        this.buffer = UByteArray(size.toInt())
        this.intLength = this.buffer.size
        this.intByteOffset = 0
    }

    public constructor() : this(UByteArray(0)) {
    }

    public constructor(other: Uint8Array) {
        val start = other.intByteOffset
        this.buffer = other.buffer.copyOfRange(start, start + other.intLength)
        this.intLength = other.intLength
        this.intByteOffset = 0
    }

    public constructor(data: UByteArray) {
        this.buffer = data
        this.intLength = data.size
        this.intByteOffset = 0
    }

    public constructor(data: UByteArray, offset: Double, length: Double) :
        this(data, offset.toInt(), length.toInt())

    private constructor(data: UByteArray, offset: Int, length: Int) {
        this.buffer = data
        this.intLength = length
        this.intByteOffset = offset
    }

    /** The element at `idx` in its own type; used by transpiled code with an `Int` index. */
    internal fun getAt(idx: Int): UByte {
        return this.buffer[this.intByteOffset + idx]
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: UByte) {
        this.buffer[this.intByteOffset + idx] = value
    }

    public inline operator fun get(idx: Int): Double {
        return this.buffer[this.intByteOffset + idx].toInt().toDouble()
    }

    public inline operator fun get(idx: Double): Double {
        return this[idx.toInt()]
    }

    public inline operator fun set(idx: Int, value: Double) {
        this.buffer[this.intByteOffset + idx] = value.toLong().toUByte()
    }

    public fun set(subarray: Uint8Array, pos: Double = 0.0) {
        if (pos < 0 || pos + subarray.intLength > intLength) {
            throw RangeError("offset is out of bounds")
        }
        subarray.buffer.copyInto(buffer, intByteOffset + pos.toInt(),
            subarray.intByteOffset,
            subarray.intByteOffset + subarray.intLength)
    }

    override fun iterator(): Iterator<UByte> {
        val self = this
        return object : Iterator<UByte> {
            private var index = 0
            override fun hasNext() = index < self.intLength
            override fun next(): UByte = self.buffer[self.intByteOffset + index++]
        }
    }

    private fun resolve(index: Double): Int {
        if (index.isNaN()) {
            return 0
        }
        if (index < 0) {
            return maxOf(index.toInt() + intLength, 0)
        }
        return minOf(index, intLength.toDouble()).toInt()
    }

    internal fun subarray(begin: Double, end: Double): Uint8Array {
        val s = resolve(begin)
        val e = resolve(end)
        return Uint8Array(buffer, intByteOffset + s, maxOf(e - s, 0))
    }

    internal fun subarray(begin: Double): Uint8Array {
        return subarray(begin, length)
    }

    internal fun reverse() {
        buffer.reverse(intByteOffset, intByteOffset + intLength)
    }

    internal fun slice(begin: Double, end: Double): Uint8Array {
        val s = resolve(begin)
        val e = resolve(end)
        val from = intByteOffset + s
        return Uint8Array(buffer.copyOfRange(from, from + maxOf(e - s, 0)))
    }

    internal fun slice(begin: Double): Uint8Array {
        return slice(begin, length)
    }

    internal fun slice(): Uint8Array {
        return slice(0.0, length)
    }

    public fun fill(value: Double, start: Double, end: Double): Uint8Array {
        val s = resolve(start)
        val e = resolve(end)
        buffer.fill(value.toLong().toUByte(), intByteOffset + s, intByteOffset + maxOf(e, s))
        return this
    }

    public fun fill(value: Double, start: Double): Uint8Array {
        return fill(value, start, length)
    }

    public fun fill(value: Double): Uint8Array {
        return fill(value, 0.0, length)
    }
}
