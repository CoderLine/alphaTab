package alphaTab.core

import alphaTab.core.ecmaScript.DataView
import alphaTab.core.ecmaScript.Float32Array
import alphaTab.core.ecmaScript.Float64Array
import alphaTab.core.ecmaScript.Int16Array
import alphaTab.core.ecmaScript.Int32Array
import alphaTab.core.ecmaScript.RangeError
import alphaTab.core.ecmaScript.Uint8Array
import org.junit.Assert.assertEquals
import org.junit.Assert.assertSame
import org.junit.Assert.assertThrows
import org.junit.Test

@ExperimentalUnsignedTypes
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
        assertEquals(0.5, DataView(buffer).getFloat32(12.0, true), 0.0)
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
        assertEquals(listOf(0.0, 2.0, 2.0, 0.0), f.map { it })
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
        assertEquals(listOf(1.0, 2.0, 3.0, 4.0), a.map { it })
        assertThrows(RangeError::class.java) { a.set(Float64Array(3.0), 2.0) }
    }

    @Test
    fun dataViewReadsAndWritesAllWidths() {
        val view = DataView(UByteArray(16))
        view.setUint8(0.0, 200.0)
        assertEquals(200.0, view.getUint8(0.0), 0.0)
        assertEquals(-56.0, view.getInt8(0.0), 0.0)
        view.setUint16(1.0, 0xABCD.toDouble(), true)
        assertEquals(0xABCD.toDouble(), view.getUint16(1.0, true), 0.0)
        assertEquals(0xCDAB.toDouble(), view.getUint16(1.0, false), 0.0)
        view.setInt16(3.0, -2.0, false)
        assertEquals(-2.0, view.getInt16(3.0, false), 0.0)
        view.setUint32(5.0, 3735928559.0, true)
        assertEquals(3735928559.0, view.getUint32(5.0, true), 0.0)
        assertEquals(-559038737.0, view.getInt32(5.0, true), 0.0)
        view.setFloat32(8.0, 1.5, true)
        assertEquals(1.5, view.getFloat32(8.0, true), 0.0)
        view.setFloat64(8.0, Math.PI, false)
        assertEquals(Math.PI, view.getFloat64(8.0, false), 0.0)
        assertThrows(RangeError::class.java) { view.getUint32(14.0, true) }
    }
}
