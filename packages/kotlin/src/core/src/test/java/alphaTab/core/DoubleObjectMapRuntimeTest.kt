package alphaTab.core

import alphaTab.collections.DoubleObjectMap
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class DoubleObjectMapRuntimeTest {
    @Test
    fun nullValuesAreStoredAndIterated() {
        val map = DoubleObjectMap<String?>()
        map.set(1.0, null)
        map.set(2.0, "two")
        map.set(1.0, null)
        assertTrue(map.has(1.0))
        assertNull(map.get(1.0))
        val seen = ArrayList<String>()
        for ((key, value) in map) {
            seen.add("$key=$value")
        }
        assertEquals(listOf("1.0=null", "2.0=two"), seen)
    }
}
