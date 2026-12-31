@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

import alphaTab.core.ecmaScript.DataView
import alphaTab.core.ecmaScript.Float32Array
import alphaTab.core.ecmaScript.Float64Array
import alphaTab.core.ecmaScript.Int16Array
import alphaTab.core.ecmaScript.Int32Array
import alphaTab.core.ecmaScript.RangeError
import alphaTab.core.ecmaScript.TextDecoder
import alphaTab.core.ecmaScript.Uint8Array
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test

class TypedArrayRuntimeTest {
    @Test
    fun float64ArrayAliasesBuffer() {
        val buffer = UByteArray(32)
        val a = Float64Array(buffer, 8.0, 2.0)
        val b = Float64Array(buffer)
        a[0] = 1.5
        a[1] = -2.25
        assertEquals(1.5, b[1], 0.0)
        assertEquals(-2.25, b[2], 0.0)
        assertEquals(2.0, a.length, 0.0)
        b[1] = 7.0
        assertEquals(7.0, a[0], 0.0)
    }

    @Test
    fun int16AndFloat32AliasBuffer() {
        val buffer = UByteArray(16)
        val ints = Int16Array(buffer, 4.0, 2.0)
        ints[0] = -2.0
        ints[1] = 300.0
        val bytes = Uint8Array(buffer)
        assertEquals(254.0, bytes[4], 0.0)
        assertEquals(255.0, bytes[5], 0.0)
        assertEquals(44.0, bytes[6], 0.0)
        assertEquals(1.0, bytes[7], 0.0)

        val floats = Float32Array(buffer, 8.0, 2.0)
        floats[1] = 0.5
        assertEquals(0.5, DataView(Uint8Array(buffer).arrayBuffer).getFloat32(12.0, true), 0.0)
    }

    @Test
    fun subarrayAliasesAndSliceCopies() {
        val a = Float32Array(floatArrayOf(1f, 2f, 3f, 4f))
        val sub = a.subarray(1.0, 3.0)
        sub[0] = 20.0
        assertEquals(20.0, a[1], 0.0)
        assertEquals(2.0, sub.length, 0.0)

        val copy = a.slice(1.0, 3.0)
        copy[0] = 99.0
        assertEquals(20.0, a[1], 0.0)
        assertEquals(3.0, a.subarray(-2.0, 4.0)[0], 0.0)

        val buffer = UByteArray(16)
        val aliased = Int32Array(buffer)
        aliased.subarray(1.0, 3.0)[0] = 5.0
        assertEquals(5.0, aliased[1], 0.0)
    }

    @Test
    fun fillReturnsArrayAndSupportsRange() {
        val a = Int32Array(5.0)
        assertSame(a, a.fill(-1.0))
        assertEquals(-1.0, a[4], 0.0)
        val f = Float64Array(4.0)
        f.fill(2.0, 1.0, 3.0)
        assertEquals(listOf(0.0, 2.0, 2.0, 0.0), f.data.toList())
        val u = Uint8Array(4.0)
        u.fill(7.0, 2.0)
        assertEquals(7.0, u[3], 0.0)
        assertEquals(0.0, u[1], 0.0)
    }

    @Test
    fun setCopiesWithOptionalOffset() {
        val a = Float64Array(4.0)
        a.set(Float64Array(doubleArrayOf(1.0, 2.0)))
        a.set(Float64Array(doubleArrayOf(3.0, 4.0)), 2.0)
        assertEquals(listOf(1.0, 2.0, 3.0, 4.0), a.data.toList())
        assertThrows(RangeError::class.java) { a.set(Float64Array(3.0), 2.0) }
    }

    private fun elements(bytes: Iterable<UByte>): List<Int> = bytes.map { it.toInt() }

    private fun sequence(size: Int): UByteArray {
        return UByteArray(size) { it.toUByte() }
    }

    @Test
    fun uint8ArrayViewsCarryTheirOffset() {
        val buffer = sequence(10)
        val view = Uint8Array(buffer, 2.0, 6.0)
        assertEquals(2.0, view.byteOffset, 0.0)
        assertEquals(6.0, view.length, 0.0)
        assertEquals(6, view.intLength)
        assertEquals(2.0, view[0], 0.0)
        assertEquals(7.0, view[5.0], 0.0)
        assertEquals(4.toUByte(), view.getAt(2))

        val sub = view.subarray(1.0, 4.0)
        assertEquals(3.0, sub.byteOffset, 0.0)
        assertEquals(3.0, sub.length, 0.0)
        assertEquals(3.0, sub[0], 0.0)
        val tail = sub.subarray(-1.0)
        assertEquals(5.0, tail.byteOffset, 0.0)
        assertEquals(1.0, tail.length, 0.0)
        assertEquals(5.0, tail[0], 0.0)

        sub[1] = 300.0
        assertEquals(44.0, view[2], 0.0)
        assertEquals(44.toUByte(), buffer[4])
        tail.setAt(0, 200.toUByte())
        assertEquals(200.0, view[3], 0.0)
        assertEquals(200.toUByte(), buffer[5])
    }

    @Test
    fun uint8ArrayRangeOperationsStayInsideTheView() {
        val buffer = sequence(10)
        val view = Uint8Array(buffer, 3.0, 4.0)

        val copy = view.slice(1.0, 3.0)
        assertEquals(0.0, copy.byteOffset, 0.0)
        assertEquals(listOf(4, 5), elements(copy))
        copy[0] = 99.0
        assertEquals(4.toUByte(), buffer[4])

        view.fill(9.0, 1.0, 3.0)
        assertEquals(listOf(0, 1, 2, 3, 9, 9, 6, 7, 8, 9), buffer.map { it.toInt() })

        view.reverse()
        assertEquals(listOf(0, 1, 2, 6, 9, 9, 3, 7, 8, 9), buffer.map { it.toInt() })

        view.set(Uint8Array(sequence(5)).subarray(3.0, 5.0), 2.0)
        assertEquals(listOf(0, 1, 2, 6, 9, 3, 4, 7, 8, 9), buffer.map { it.toInt() })
        assertThrows(RangeError::class.java) { view.set(Uint8Array(sequence(3)), 2.0) }
    }

    @Test
    fun uint8ArrayIteratesOnlyItsView() {
        val view = Uint8Array(sequence(10), 4.0, 3.0)
        assertEquals(listOf(4, 5, 6), elements(view))

        val iterator = view.subarray(2.0).iterator()
        assertEquals(6.toUByte(), iterator.next())
        assertFalse(iterator.hasNext())
        assertFalse(Uint8Array(sequence(4), 4.0, 0.0).iterator().hasNext())
    }

    @Test
    fun textDecoderReadsOnlyTheView() {
        val bytes = Uint8Array("xxABCyy".encodeToByteArray().asUByteArray())
        assertEquals("ABC", TextDecoder("utf-8").decode(bytes.subarray(2.0, 5.0)))
    }

    @Test
    fun viewsOfDifferentTypesShareOneBuffer() {
        val buffer = UByteArray(24)
        val ints = Int16Array(buffer, 2.0, 3.0)
        val floats = Float32Array(buffer, 8.0, 2.0)
        val doubles = Float64Array(buffer, 16.0, 1.0)
        val bytes = Uint8Array(buffer, 2.0, 22.0)
        val data = DataView(bytes.arrayBuffer, 2.0)

        ints[2] = 0x1234.toDouble()
        assertEquals(0x34.toDouble(), bytes[4], 0.0)
        assertEquals(0x12.toDouble(), bytes[5], 0.0)
        assertEquals(0x1234.toDouble(), data.getInt16(4.0, true), 0.0)

        floats[1] = -0.75
        assertEquals(-0.75, data.getFloat32(10.0, true), 0.0)
        data.setFloat64(14.0, 6.5, true)
        assertEquals(6.5, doubles[0], 0.0)

        bytes.setAt(0, 0x80.toUByte())
        bytes[1] = 0xFF.toDouble()
        assertEquals(-128.0, ints[0], 0.0)
        assertEquals((-128).toShort(), ints.subarray(0.0, 1.0).getAt(0))
    }

    @Test
    fun arraysOfTheJvmAreSharedNotCopied() {
        val file = ByteArray(16)
        val bytes = Uint8Array(file)
        assertSame(file, bytes.buffer.asByteArray())
        assertSame(file, bytes.subarray(2.0).buffer.asByteArray())
        file[1] = 7
        assertEquals(7.0, bytes[1], 0.0)

        val floats = floatArrayOf(1f, 2f, 3f)
        val array = Float32Array(floats)
        assertSame(floats, array.data)
        val window = array.subarray(1.0)
        floats[2] = 8f
        assertEquals(8.0, window[1], 0.0)
        assertEquals(listOf(2f, 8f), window.data.toList())

        val shorts = Int16Array(UByteArray(4) { 1u })
        assertEquals(257.0, shorts[1], 0.0)
        assertEquals(1.0, Int16Array(UByteArray(8), 6.0).length, 0.0)
    }
}
