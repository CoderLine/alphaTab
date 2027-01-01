@file:OptIn(ExperimentalUnsignedTypes::class)

package alphaTab.core

import alphaTab.core.ecmaScript.Float32Array
import alphaTab.core.ecmaScript.Float64Array
import alphaTab.core.ecmaScript.Int16Array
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
    fun setCopiesWithOptionalOffset() {
        val a = Float64Array(4.0)
        a.set(Float64Array(doubleArrayOf(1.0, 2.0)))
        a.set(Float64Array(doubleArrayOf(3.0, 4.0)), 2.0)
        assertEquals(listOf(1.0, 2.0, 3.0, 4.0), a.map { it })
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
