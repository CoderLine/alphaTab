@file:Suppress("UNUSED_PARAMETER")
@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

import alphaTab.core.ecmaScript.RangeError

// One function per kind of array: the JVM has no operation for all of them. The type parameter names the element.
internal object NativeArraysPartials {
    fun <T> copy(source: DoubleArray, from: Int, target: DoubleArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: FloatArray, from: Int, target: FloatArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: IntArray, from: Int, target: IntArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: ShortArray, from: Int, target: ShortArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: ByteArray, from: Int, target: ByteArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: BooleanArray, from: Int, target: BooleanArray, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> copy(source: Array<T>, from: Int, target: Array<T>, to: Int, count: Int) {
        System.arraycopy(source, from, target, to, count)
    }
    fun <T> fill(target: DoubleArray, value: Double, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: FloatArray, value: Float, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: IntArray, value: Int, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: ShortArray, value: Short, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: ByteArray, value: Byte, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: BooleanArray, value: Boolean, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: Array<T>, value: T, from: Int, to: Int) = target.fill(value, from, to)
    fun <T> fill(target: ByteArray, value: UByte, from: Int, to: Int) = target.fill(value.toByte(), from, to)
    fun <T> fill(target: ShortArray, value: UShort, from: Int, to: Int) = target.fill(value.toShort(), from, to)
    fun <T> fill(target: IntArray, value: UInt, from: Int, to: Int) = target.fill(value.toInt(), from, to)

    fun <T> missing(array: DoubleArray): Double = Double.NaN
    fun <T> missing(array: FloatArray): Float = Float.NaN

    @Suppress("UNCHECKED_CAST")
    fun <T> missing(array: Array<T>): T = null as T
    fun <T> missing(array: Any): T = throw RangeError("The element no longer exists")

    fun <T> toUnsigned(array: ByteArray): UByteArray = array.asUByteArray()
    fun <T> toUnsigned(array: ShortArray): UShortArray = array.asUShortArray()
    fun <T> toUnsigned(array: IntArray): UIntArray = array.asUIntArray()
    fun <T> ofUnsigned(array: UByteArray): ByteArray = array.asByteArray()
}
