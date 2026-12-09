package alphaTab.collections

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Test

class DoubleListTest {
    private fun contents(list: DoubleList): DoubleArray {
        return DoubleArray(list.length.toInt()) { list[it] }
    }

    private fun listOf(vararg values: Double): DoubleList {
        val list = DoubleList()
        for (v in values) {
            list.push(v)
        }
        return list
    }

    @Test
    fun spliceRemovesFromTheMiddle() {
        val list = listOf(0.0, 1.0, 2.0, 3.0, 4.0, 5.0)
        list.splice(1.0, 1.0)
        assertEquals(5.0, list.length, 0.0)
        assertArrayEquals(doubleArrayOf(0.0, 2.0, 3.0, 4.0, 5.0), contents(list), 0.0)
    }

    @Test
    fun spliceRemovesSeveralFromTheMiddle() {
        val list = listOf(0.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0)
        list.splice(2.0, 3.0)
        assertArrayEquals(doubleArrayOf(0.0, 1.0, 5.0, 6.0), contents(list), 0.0)
    }

    @Test
    fun spliceRemovesFromStartAndEnd() {
        val head = listOf(0.0, 1.0, 2.0, 3.0)
        head.splice(0.0, 2.0)
        assertArrayEquals(doubleArrayOf(2.0, 3.0), contents(head), 0.0)

        val tail = listOf(0.0, 1.0, 2.0, 3.0)
        tail.splice(2.0, 2.0)
        assertArrayEquals(doubleArrayOf(0.0, 1.0), contents(tail), 0.0)
    }
}
