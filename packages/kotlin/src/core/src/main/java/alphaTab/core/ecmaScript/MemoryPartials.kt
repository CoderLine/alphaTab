@file:Suppress("NOTHING_TO_INLINE")

package alphaTab.core.ecmaScript

/**
 * Numbers are put together from their bytes: Android has no public way to read them at once from a `ByteArray`.
 */
internal object MemoryPartials {
    fun create(byteLength: Int): ByteArray = ByteArray(byteLength)
    fun wrap(bytes: ByteArray): ByteArray = bytes

    fun copy(source: ByteArray, from: Int, target: ByteArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }

    inline fun uint8At(block: ByteArray, index: Int): UByte = block[index].toUByte()

    inline fun setUint8At(block: ByteArray, index: Int, value: UByte) {
        block[index] = value.toByte()
    }

    inline fun int16At(block: ByteArray, index: Int): Short {
        val at = 2 * index
        return ((block[at].toInt() and 0xff) or (block[at + 1].toInt() shl 8)).toShort()
    }

    inline fun setInt16At(block: ByteArray, index: Int, value: Short) {
        val at = 2 * index
        block[at] = value.toByte()
        block[at + 1] = (value.toInt() shr 8).toByte()
    }

    inline fun int32At(block: ByteArray, index: Int): Int {
        val at = 4 * index
        return (block[at].toInt() and 0xff) or
            ((block[at + 1].toInt() and 0xff) shl 8) or
            ((block[at + 2].toInt() and 0xff) shl 16) or
            (block[at + 3].toInt() shl 24)
    }

    inline fun setInt32At(block: ByteArray, index: Int, value: Int) {
        val at = 4 * index
        block[at] = value.toByte()
        block[at + 1] = (value shr 8).toByte()
        block[at + 2] = (value shr 16).toByte()
        block[at + 3] = (value shr 24).toByte()
    }

    inline fun float32At(block: ByteArray, index: Int): Float = Float.fromBits(int32At(block, index))
    inline fun setFloat32At(block: ByteArray, index: Int, value: Float) =
        setInt32At(block, index, value.toRawBits())

    inline fun float64At(block: ByteArray, index: Int): Double =
        bitsToDouble(int32At(block, 2 * index + 1), int32At(block, 2 * index))

    inline fun setFloat64At(block: ByteArray, index: Int, value: Double) {
        setInt32At(block, 2 * index, lowBits(value))
        setInt32At(block, 2 * index + 1, highBits(value))
    }

    inline fun floatToBits(value: Float): Int = value.toRawBits()
    inline fun bitsToFloat(bits: Int): Float = Float.fromBits(bits)
    inline fun highBits(value: Double): Int = (value.toRawBits() shr 32).toInt()
    inline fun lowBits(value: Double): Int = value.toRawBits().toInt()
    inline fun bitsToDouble(high: Int, low: Int): Double =
        Double.fromBits((high.toLong() shl 32) or (low.toLong() and 0xffffffffL))
}
