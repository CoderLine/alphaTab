package alphaTab.core.ecmaScript

@Suppress("NOTHING_TO_INLINE")
@ExperimentalUnsignedTypes
internal class Uint16Array : Iterable<UShort> {
    private val _data: UShortArray

    public val length: Double
        get() {
            return _data.size.toDouble()
        }

    public constructor(size: Double) {
        _data = UShortArray(size.toInt())
    }

    public inline operator fun get(index: Double): Double {
        return _data[index.toInt()].toDouble()
    }

    public inline operator fun set(index: Double, value: Double) {
        _data[index.toInt()] = value.toLong().toUShort()
    }

    public inline operator fun get(index: Int): Double {
        return _data[index].toDouble()
    }

    public inline operator fun set(index: Int, value: Double) {
        _data[index] = value.toLong().toUShort()
    }

    /** The length as an `Int`, read by transpiled code that indexes with `Int` values. */
    internal val intLength: Int
        get() = _data.size

    /** The element at `idx` in its own type; used by transpiled code with an `Int` index. */
    internal fun getAt(idx: Int): UShort {
        return _data[idx]
    }

    /** Stores `value` at `idx`; used by transpiled code, which converts the value as JavaScript does on store. */
    internal fun setAt(idx: Int, value: UShort) {
        _data[idx] = value
    }

    override fun iterator(): Iterator<UShort> {
        return _data.iterator()
    }
}
