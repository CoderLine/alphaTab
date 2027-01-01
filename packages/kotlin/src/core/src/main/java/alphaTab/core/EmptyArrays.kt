package alphaTab.core

/** The arrays without elements, which nothing can change, so that every empty list and map shares them. */
internal object EmptyArrays {
    @JvmField val Any: Array<Any?> = arrayOfNulls(0)
    @JvmField val Double = DoubleArray(0)
    @JvmField val Float = FloatArray(0)
    @JvmField val Int = IntArray(0)
    @JvmField val Short = ShortArray(0)
    @JvmField val Byte = ByteArray(0)
    @JvmField val Boolean = BooleanArray(0)
}
