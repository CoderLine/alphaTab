package alphaTab.collections

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

@OptIn(ExperimentalUnsignedTypes::class)
class GeneratedCollectionsTest {
    @Test
    fun intListGrowsAndRemoves() {
        val list = IntList()
        for (i in 0 until 10) {
            list.push(i * 3 - 5)
        }
        assertEquals(10.0, list.length, 0.0)
        assertEquals(-5, list[0])
        assertEquals(22, list[9])
        list[1] = 100
        assertEquals(100, list[1])
        assertEquals(22, list.pop())
        assertEquals(-5, list.shift())
        assertEquals(8.0, list.length, 0.0)
        list.splice(2.0, 3.0)
        val seen = ArrayList<Int>()
        for (v in list) {
            seen.add(v)
        }
        assertEquals(listOf(100, 1, 13, 16, 19), seen)
        assertEquals(2.0, list.indexOf(13), 0.0)
        assertEquals(-1.0, list.indexOf(4), 0.0)
        assertArrayEquals(intArrayOf(100, 1, 13, 16, 19), list.spread())
        assertEquals("1,13,16,19,100", list.sort().join(","))
        assertEquals(149, list.reduce(fun(acc: Int, v: Int): Int { return acc + v }, 0))
        assertEquals(0, IntList().pop())
    }

    @Test
    fun intListSizeAndVarargConstructors() {
        val sized = IntList(3)
        assertEquals(3.0, sized.length, 0.0)
        assertEquals(0, sized[2])
        val single = IntList(*intArrayOf(5))
        assertEquals(1.0, single.length, 0.0)
        assertEquals(5, single[0])
        val mapped = IntList(1, 2, 3).map(fun(v: Int): Int { return v * 2 })
        assertEquals("2,4,6", mapped.join(","))
        val halves = IntList(1, 2, 3).map(fun(v: Int): Double { return v / 2.0 })
        assertEquals(1.5, halves[2], 0.0)
    }

    @Test
    fun uByteListKeepsValuesAbove127() {
        val list = UByteList()
        for (i in 0 until 6) {
            list.push((250 + i).toUByte())
        }
        assertEquals(6.0, list.length, 0.0)
        assertEquals(255.toUByte(), list[5])
        list[0] = 128u
        var sum = 0
        for (b in list) {
            sum += b.toInt()
        }
        assertEquals(128 + 251 + 252 + 253 + 254 + 255, sum)
        assertEquals(5.0, list.indexOf(255u), 0.0)
        assertEquals("128,251,252,253,254,255", list.join(","))
        list.splice(1.0, 4.0)
        assertEquals("128,255", list.join(","))
        assertEquals(255.toUByte(), list.pop())
        assertEquals(128.toUByte(), list.pop())
        assertEquals(0.toUByte(), list.pop())
        assertEquals(0.0, list.length, 0.0)
    }

    @Test
    fun floatListJoinsAsDouble() {
        val list = FloatList()
        for (i in 0 until 5) {
            list.push(i / 4f)
        }
        list.push(0.1f)
        assertEquals(6.0, list.length, 0.0)
        assertEquals("0,0.25,0.5,0.75,1,0.10000000149011612", list.join(","))
        assertTrue(FloatList().pop().isNaN())
        assertEquals("1,0.75,0.5,0.25,0.10000000149011612,0", list.sort { a, b -> (b - a).toDouble() }.join(","))
        assertEquals(1.0f, list.shift())
        assertEquals(5.0, list.length, 0.0)
    }

    @Test
    fun shortFloatMapGrowsAndDeletes() {
        val map = ShortFloatMap()
        for (i in 0 until 20) {
            map.set((i * -100).toShort(), i / 8f)
        }
        assertEquals(20.0, map.size, 0.0)
        assertTrue(map.has(-1900))
        assertEquals(0.375f, map.get(-300))
        map.set(-300, 2f)
        assertEquals(2f, map.get(-300))
        map.delete(-300)
        assertFalse(map.has(-300))
        assertNull(map.get(-300))
        assertEquals(19.0, map.size, 0.0)
        var keySum = 0
        for (k in map.keys()) {
            keySum += k
        }
        assertEquals(-(19 * 20 / 2) * 100 + 300, keySum)
        var valueSum = 0.0
        for (v in map.values()) {
            valueSum += v
        }
        assertEquals((19 * 20 / 2) / 8.0 - 0.375, valueSum, 0.0)
        val entries = map.entries().map { "${it.v0}=${it.v1}" }
        assertEquals("0=0.0", entries[0])
        assertEquals("-400=0.5", entries[3])
        val copy = ShortFloatMap(map)
        assertEquals(19.0, copy.size, 0.0)
        map.clear()
        assertEquals(0.0, map.size, 0.0)
        assertEquals(19.0, copy.size, 0.0)
    }

    @Test
    fun uIntIntMapUsesFullUnsignedRange() {
        val map = UIntIntMap()
        map.set(4000000000u, -1)
        map.set(0u, 7)
        for (i in 1u..10u) {
            map.set(i * 400000000u, i.toInt())
        }
        assertEquals(11.0, map.size, 0.0)
        assertEquals(10, map.get(4000000000u))
        assertEquals(7, map.get(0u))
        val pairs = ArrayList<String>()
        for ((k, v) in map) {
            pairs.add("$k=$v")
        }
        assertEquals("4000000000=10", pairs[0])
        assertEquals("400000000=1", pairs[2])
        map.delete(0u)
        assertFalse(map.has(0u))
        val keys = ArrayList<UInt>()
        for (k in map.keys()) {
            keys.add(k)
        }
        assertEquals(10, keys.size)
    }

    @Test
    fun floatKeysFollowSameValueZero() {
        val map = FloatBooleanMap()
        map.set(-0.0f, true)
        assertTrue(map.has(0.0f))
        assertEquals(true, map.get(0.0f))
        map.set(Float.NaN, false)
        assertTrue(map.has(Float.NaN))
        assertEquals(2.0, map.size, 0.0)
        val keys = ArrayList<Float>()
        for (k in map.keys()) {
            keys.add(k)
        }
        assertEquals(0.0f.toRawBits(), keys[0].toRawBits())
        map.delete(0.0f)
        assertFalse(map.has(-0.0f))
    }

    @Test
    fun intObjectMapStoresObjectsAndNull() {
        val map = IntObjectMap<String?>()
        for (i in -10..10) {
            map.set(i * 1000, "v$i")
        }
        map.set(5000, null)
        assertEquals(21.0, map.size, 0.0)
        assertTrue(map.has(5000))
        assertNull(map.get(5000))
        assertNull(map.get(5001))
        assertEquals("v-10", map.get(-10000))
        map.delete(-10000)
        assertEquals(20.0, map.size, 0.0)
        val values = ArrayList<String?>()
        for (v in map.values()) {
            values.add(v)
        }
        assertEquals("v-9", values[0])
        var keySum = 0
        for (k in map.keys()) {
            keySum += k
        }
        assertEquals(10000, keySum)
        val entries = map.entries().toList()
        assertEquals(-9000, entries[0].v0)
        assertEquals("v-9", entries[0].v1)
        val fromTuples = IntObjectMap<String>(listOf(alphaTab.core.IntObjectArrayTuple(1, "a"), alphaTab.core.IntObjectArrayTuple(2, "b")))
        assertEquals("b", fromTuples.get(2))
    }

    @Test
    fun uShortObjectMapKeepsKeysAbove32767() {
        val map = UShortObjectMap<String>()
        map.set(65535u, "max")
        map.set(32768u, "mid")
        map.set(1u, "one")
        map.set(2u, "two")
        map.set(3u, "three")
        assertEquals("max", map.get(65535u))
        assertEquals("mid", map.get(32768u))
        val keys = ArrayList<Int>()
        for (k in map.keys()) {
            keys.add(k.toInt())
        }
        assertEquals(listOf(65535, 32768, 1, 2, 3), keys)
    }

    @Test
    fun objectIntMapCountsAndCopies() {
        val map = ObjectIntMap<String>()
        for (w in listOf("a", "b", "a", "c", "a", "b", "d", "e", "f")) {
            map.set(w, (map.get(w) ?: 0) + 1)
        }
        assertEquals(6.0, map.size, 0.0)
        assertEquals(3, map.get("a"))
        assertNull(map.get("z"))
        map.delete("c")
        assertFalse(map.has("c"))
        var sum = 0
        for (v in map.values()) {
            sum += v
        }
        assertEquals(8, sum)
        val keys = ArrayList<String>()
        for (k in map.keys()) {
            keys.add(k)
        }
        assertEquals(listOf("a", "b", "d", "e", "f"), keys)
        val entries = map.entries().toList()
        assertEquals("a", entries[0].v0)
        assertEquals(3, entries[0].v1)
        assertEquals(5.0, ObjectIntMap(map).size, 0.0)
    }

    @Test
    fun objectUByteMapStoresUnsignedValues() {
        val map = ObjectUByteMap<String>()
        for (i in 0 until 8) {
            map.set("k$i", (200 + i * 7).toUByte())
        }
        assertEquals(8.0, map.size, 0.0)
        assertEquals(249.toUByte(), map.get("k7"))
        val values = ArrayList<Int>()
        for (v in map.values()) {
            values.add(v.toInt())
        }
        assertEquals(listOf(200, 207, 214, 221, 228, 235, 242, 249), values)
        map.delete("k0")
        assertNull(map.get("k0"))
        val entries = map.entries().toList()
        assertEquals("k1", entries[0].v0)
        assertEquals(207.toUByte(), entries[0].v1)
    }

    @Test
    fun objectFloatMapStoresFloatValues() {
        val map = ObjectFloatMap<String>()
        map.set("tenth", 0.1f)
        map.set("half", 0.5f)
        assertEquals(0.1f, map.get("tenth"))
        var sum = 0.0
        for (v in map.values()) {
            sum += v
        }
        assertEquals(0.6000000014901161, sum, 0.0)
    }
}
