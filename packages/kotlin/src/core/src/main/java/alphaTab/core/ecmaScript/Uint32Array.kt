@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core.ecmaScript

internal class Uint32Array : Iterable<UInt> {
    private val _data: UIntArray

    public val length: Double
        get() {
            return _data.size.toDouble()
        }

    public constructor(size: Double) {
        _data = UIntArray(size.toInt())
    }

    public operator fun get(index: Double): Double {
        return _data[index.toInt()].toLong().toDouble()
    }

    public operator fun set(index: Double, value: Double) {
        _data[index.toInt()] = value.toLong().toUInt()
    }

    public operator fun get(index: Int): Double {
        return _data[index].toLong().toDouble()
    }

    public operator fun set(index: Int, value: Double) {
        _data[index] = value.toLong().toUInt()
    }

    public fun fill(i: UInt) {
        _data.fill(i)
    }

    /** The length as an `Int`, read by transpiled code that indexes with `Int` values. */
    internal val intLength: Int
        get() = _data.size

    /** The element at `idx` in its own type; used by transpiled code with an `Int` index. */
    internal fun getAt(idx: Int): UInt {
        return _data[idx]
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: UInt) {
        _data[idx] = value
    }

    override fun iterator(): Iterator<UInt> {
        return _data.iterator()
    }

}
