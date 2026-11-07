package alphaTab.core.ecmaScript

@Suppress("NOTHING_TO_INLINE")
@ExperimentalUnsignedTypes
public class Uint8Array : Iterable<UByte> {
    public val buffer: ArrayBuffer
    public val length: Double
    public val byteOffset: Double

    internal constructor(x: Iterable<Double>) {
        this.buffer = x.map { d -> d.toLong().toUByte() }.toUByteArray()
        this.length = this.buffer.size.toDouble()
        this.byteOffset = 0.0
    }

    internal constructor(size: Double) {
        this.buffer = UByteArray(size.toInt())
        this.length = size
        this.byteOffset = 0.0
    }

    public constructor() : this(UByteArray(0)) {
    }

    public constructor(data: UByteArray) {
        this.buffer = data
        this.length = data.size.toDouble()
        this.byteOffset = 0.0
    }

    public constructor(data: UByteArray, offset: Double, length: Double) {
        this.buffer = data
        this.length = length
        this.byteOffset = offset
    }

    /** The length as an `Int`, read by transpiled code that indexes with `Int` values. */
    internal val intLength: Int
        get() = length.toInt()

    /** The element at `idx` in its own type; used by transpiled code with an `Int` index. */
    internal fun getAt(idx: Int): UByte {
        return this.buffer[this.byteOffset.toInt() + idx]
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: UByte) {
        this.buffer[this.byteOffset.toInt() + idx] = value
    }

    public inline operator fun get(idx: Int): Double {
        return this.buffer[this.byteOffset.toInt() + idx].toDouble()
    }

    public inline operator fun get(idx: Double): Double {
        return this[idx.toInt()]
    }

    public inline operator fun set(idx: Int, value: Double) {
        this.buffer[this.byteOffset.toInt() + idx] = value.toLong().toUByte()
    }

    public fun set(subarray: Uint8Array, pos: Double = 0.0) {
        if (pos < 0 || pos + subarray.length > length) {
            throw RangeError("offset is out of bounds")
        }
        subarray.buffer.copyInto(buffer, (byteOffset + pos).toInt(),
            subarray.byteOffset.toInt(),
            (subarray.byteOffset + subarray.length).toInt())
    }

    override fun iterator(): Iterator<UByte> {
        val offset = this.byteOffset.toInt()
        return (0 until length.toInt()).map { buffer[offset + it] }.iterator()
    }

    private fun resolve(index: Double): Int {
        if (index.isNaN()) {
            return 0
        }
        if (index < 0) {
            return maxOf(index.toInt() + length.toInt(), 0)
        }
        return minOf(index, length).toInt()
    }

    internal fun subarray(begin: Double, end: Double): Uint8Array {
        val s = resolve(begin)
        val e = resolve(end)
        return Uint8Array(
            buffer,
            this.byteOffset + s,
            maxOf(e - s, 0).toDouble()
        )
    }

    internal fun subarray(begin: Double): Uint8Array {
        return subarray(begin, length)
    }

    internal fun reverse() {
        buffer.reverse(this.byteOffset.toInt(), this.byteOffset.toInt() + this.length.toInt())
    }

    internal fun slice(begin: Double, end: Double): Uint8Array {
        val s = resolve(begin)
        val e = resolve(end)
        val from = byteOffset.toInt() + s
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
        val from = byteOffset.toInt()
        buffer.fill(value.toLong().toUByte(), from + s, from + maxOf(e, s))
        return this
    }

    public fun fill(value: Double, start: Double): Uint8Array {
        return fill(value, start, length)
    }

    public fun fill(value: Double): Uint8Array {
        return fill(value, 0.0, length)
    }
}
