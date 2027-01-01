package alphaTab.collections

import alphaTab.LogLevel
import alphaTab.core.ArrayTuple
import alphaTab.core.DoubleObjectArrayTuple
import alphaTab.core.ecmaScript.DoubleSet
import alphaTab.core.ecmaScript.Set
import alphaTab.model.JsonConverter
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertThrows
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * What apps do with the lists and maps of the API where it differs from JavaScript. The rules of JavaScript are tested
 * by the tests of the shared runtime.
 */
class PublicCollectionsTest {
    @Test
    fun listsOfNumbers() {
        val list = DoubleList(1.0, 2.0)
        list.push(3.0)
        list.push(4.0, 5.0)
        val last: Double = list.pop()
        assertEquals(5.0, last, 0.0)
        val first: Double = list.shift()
        assertEquals(1.0, first, 0.0)
        list.splice(0.0, 1.0)
        list.splice(1.0, 0.0, 9.0)
        assertArrayEquals(doubleArrayOf(3.0, 9.0, 4.0), list.spread(), 0.0)
        var sum = 0.0
        for (value in list) {
            sum += value
        }
        assertEquals(16.0, sum, 0.0)
        assertTrue(DoubleList().pop().isNaN())
        assertEquals(2.0, DoubleList(2).length, 0.0)
        assertEquals(1.0, DoubleList(2.0).length, 0.0)
        assertEquals("10,9", DoubleList(9.0, 10.0).sort().join(","))
        assertEquals("9,10", DoubleList(10.0, 9.0).sort { a, b -> a - b }.join(","))
    }

    @Test
    fun listsOfObjects() {
        val list = List("a", "bb")
        list.push("ccc")
        list.unshift("")
        val removed: String = list.pop()
        assertEquals("ccc", removed)
        val lengths: DoubleList = list.map(fun(v: String): Double { return v.length.toDouble() })
        assertEquals("0,1,2", lengths.join(","))
        val whole: List<Int> = list.map(fun(v: String): Int { return v.length })
        assertEquals(2, whole[2])
        assertEquals("a", list.splice(1.0, 1.0, listOf("x", "y")).join(","))
        assertEquals(listOf("", "x", "y", "bb"), list.toList())
        assertEquals("x,y,bb", list.splice(1.0).join(","))
        assertEquals(listOf<String?>(null, null), List<String?>(2).toList())
    }

    @Test
    fun mapsWithEntries() {
        val map = DoubleObjectMap<String?>(listOf(DoubleObjectArrayTuple(1.0, null), DoubleObjectArrayTuple(2.0, "two")))
        map.set(1.0, null)
        assertTrue(map.has(1.0))
        assertNull(map.get(1.0))
        val seen = ArrayList<String>()
        for ((key, value) in map) {
            seen.add("$key=$value")
        }
        assertEquals(listOf("1.0=null", "2.0=two"), seen)
        assertEquals(listOf("1.0=null", "2.0=two"), map.map { "${it.key}=${it.value}" })
        val keys: IDoubleIterable = map.keys()
        assertEquals(3.0, keys.sum(), 0.0)
        assertEquals(listOf(null, "two"), map.values().toList())

        val names = Map(listOf(ArrayTuple("a", "b")))
        val copy = Map(names)
        names.delete("a")
        assertEquals(0.0, names.size, 0.0)
        assertEquals("b", copy.get("a"))
        for ((key, _) in copy) {
            copy.delete(key)
        }
        assertEquals(0.0, copy.size, 0.0)
    }

    @Test
    fun setsOfNumbers() {
        val set = DoubleSet(listOf(3.0, 1.0, 3.0, -0.0))
        assertEquals(3.0, set.size, 0.0)
        assertTrue(set.has(0.0))
        assertEquals(listOf(3.0, 1.0, 0.0), set.toList())
        assertEquals(listOf(3.0, 1.0), DoubleSet(3.0, 1.0).toList())
        assertEquals(listOf(4.0), DoubleSet(Set(listOf(4.0))).toList())
        assertEquals(0.0, DoubleSet().size, 0.0)
        assertEquals(0.0, DoubleSet(null).size, 0.0)

        val seen = ArrayList<Double>()
        for (value in set) {
            seen.add(value)
            set.delete(value)
            if (value == 3.0) {
                set.delete(1.0)
                set.add(5.0)
            }
        }
        assertEquals(listOf(3.0, 0.0, 5.0), seen)
        set.add(7.0)
        set.forEach { seen.add(it) }
        assertEquals(7.0, seen.last(), 0.0)

        val items = set.iterator()
        assertEquals(7.0, items.next(), 0.0)
        assertFalse(items.hasNext())
        assertThrows(NoSuchElementException::class.java) { items.next() }
        set.add(8.0)
        assertFalse(items.hasNext())

        val removed = set.iterator()
        assertTrue(removed.hasNext() && removed.hasNext())
        set.delete(7.0)
        assertEquals(7.0, removed.next(), 0.0)
        assertEquals(8.0, removed.next(), 0.0)
    }

    private data class Key(var id: Int)

    @Test
    fun objectsAreComparedByIdentity() {
        val keys = (0 until 12).map { Key(1) }
        val list = List(keys[0])
        assertTrue(list.includes(keys[0]))
        assertFalse(list.includes(keys[1]))
        assertEquals(-1.0, list.indexOf(keys[1]), 0.0)

        val map = Map<Key, String>()
        val set = Set<Key>()
        for ((i, key) in keys.withIndex()) {
            assertFalse(map.has(key))
            map.set(key, "$i")
            set.add(key)
        }
        keys[3].id = 2
        assertEquals(keys.indices.map { "$it" }, keys.map { map.get(it) })
        assertEquals(12.0, map.size, 0.0)
        assertEquals(12.0, set.size, 0.0)
        assertFalse(map.has(Key(1)))
        assertFalse(set.has(Key(1)))
    }

    @Test
    fun textsAndNumbersAreComparedByValueAlsoAsObjects() {
        val map = Map<Any, String>()
        for (i in 0 until 12) {
            map.set("key$i", "text $i")
            map.set(i + 0.5, "number $i")
        }
        assertEquals("text 7", map.get(listOf("key", "7").joinToString("")))
        assertEquals("number 7", map.get(15.0 / 2))
        map.set(-0.0, "zero")
        map.set(0, "Int")
        map.set(Double.NaN, "NaN")
        assertEquals("zero", map.get(0.0))
        assertEquals("Int", map.get(0))
        assertEquals("NaN", map.get(Double.NaN))
    }

    @Test
    fun mapsOfKotlinAreReadAsJson() {
        val settings = JsonConverter.jsObjectToSettings(
            mapOf("core" to mapOf("logLevel" to "debug", "engine" to "svg"), "display" to mapOf("scale" to 1.5))
        )
        assertEquals(LogLevel.Debug, settings.core.logLevel)
        assertEquals("svg", settings.core.engine)
        assertEquals(1.5, settings.display.scale, 0.0)
    }
}
