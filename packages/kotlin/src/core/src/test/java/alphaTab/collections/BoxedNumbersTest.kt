package alphaTab.collections

import alphaTab.core.ecmaScript.DoubleSet
import com.sun.management.ThreadMXBean
import org.junit.Assert.assertTrue
import org.junit.Test
import java.lang.management.ManagementFactory

/**
 * An object for a number is invisible in the code. These tests count the bytes the thread allocates: an object needs
 * at least 16 per element.
 */
class BoxedNumbersTest {
    private class Item(val value: Double)

    private val _count = 10000
    private val _threads = ManagementFactory.getThreadMXBean() as ThreadMXBean
    private val _numbers = DoubleList()
    private val _items = List<Item>()

    init {
        for (i in 0 until _count) {
            val value = ((i * 7919) % _count).toDouble()
            _numbers.push(value)
            _items.push(Item(value))
        }
    }

    /** @param bytes what the result and copies of the list need per element. A list that grows needs up to 27. */
    private fun assertBytes(name: String, bytes: Int, action: () -> Any?) {
        action() // loads the classes
        val before = _threads.currentThreadAllocatedBytes
        action()
        val used = (_threads.currentThreadAllocatedBytes - before).toDouble() / _count
        assertTrue("$name: $used bytes per element instead of $bytes", used < bytes + 4)
    }

    @Test
    fun callbacksOfNumbers() {
        assertBytes("filter", 0) { _numbers.filter { it < 0 } }
        assertBytes("some", 0) { _numbers.some { it < 0 } }
        assertBytes("every", 0) { _numbers.every { it >= 0 } }
        assertBytes("find", 0) { _numbers.findIndex { it < 0 } }
        // the result has a type parameter as its type
        assertBytes("reduce", 24) { _numbers.reduce({ a, b -> a + b }, 0.0) }
        assertBytes("flatMap", 0) { _numbers.flatMap { emptyList<String>() } }
        assertBytes("map to numbers", 27) { _numbers.map(fun(x: Double): Double { return x * 2 }) }
        assertBytes("map to objects", 8) { _numbers.map(fun(x: Double): String? { return if (x < 0) "" else null }) }
        assertBytes("map with index", 8) { _numbers.map { x, i -> if (x + i < 0) "" else null } }
    }

    @Test
    fun callbacksOfObjects() {
        assertBytes("reduce", 24) { _items.reduce({ sum, item -> sum + item.value }, 0.0) }
        assertBytes("map to numbers", 27) { _items.map(fun(x: Item): Double { return x.value }) }
        assertBytes("map with index", 8) { _items.map { x, i -> if (i < 0) x else null } }
    }

    @Test
    fun sort() {
        // three copies of the list: one is made here
        assertBytes("numbers", 24) { _numbers.slice().sort { a, b -> a - b } }
        assertBytes("objects", 24) { _items.slice().sort { a, b -> a.value - b.value } }
        assertBytes("reference", 24) { _items.slice().sort(::compareItems) }
    }

    private fun compareItems(a: Item, b: Item) = a.value - b.value

    @Test
    fun keys() {
        val names = DoubleObjectMap<String>()
        val numbers = DoubleDoubleMap()
        for (value in _numbers) {
            names.set(value, "")
            numbers.set(value, value)
        }
        assertBytes("map to objects", 0) {
            for (value in _numbers) {
                names.set(value, names.get(value)!!)
            }
        }
        assertBytes("map to numbers", 0) {
            for (value in _numbers) {
                numbers.set(value, numbers.getOrDefault(value, 0.0) + 1)
            }
        }
        assertBytes("keys of a map", 0) {
            for (key in names.keys()) {
                numbers.has(key)
            }
        }
    }

    @Test
    fun sets() {
        val set = DoubleSet(_numbers)
        assertBytes("has", 0) { _numbers.every { set.has(it) } }
        assertBytes("add", 0) {
            for (value in _numbers) {
                set.add(value)
            }
        }
        assertBytes("delete", 0) {
            for (value in _numbers) {
                set.delete(value)
            }
        }
        // the tables of a set that grows
        assertBytes("constructor", 46) { DoubleSet(_numbers) }
        val copy = DoubleSet(_numbers)
        assertBytes("copy", 46) { DoubleSet(copy) }
        var sum = 0.0
        assertBytes("for", 0) {
            for (value in copy) {
                sum += value
            }
        }
    }
}
