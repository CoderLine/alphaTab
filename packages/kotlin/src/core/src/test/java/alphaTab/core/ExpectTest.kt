package alphaTab.core

import alphaTab.collections.DoubleList
import org.junit.Assert.assertThrows
import org.junit.Test

/** The assertions of the generated tests reject the same values as vitest. */
class ExpectTest {
    private fun fails(assertion: () -> Unit) {
        assertThrows(AssertionError::class.java) { assertion() }
    }

    @Test
    fun comparisonsNeedANumber() {
        fails { TestGlobals.expect(Double.NaN).toBeLessThan(1.0) }
        fails { TestGlobals.expect(Double.NaN).toBeGreaterThan(1.0) }
        fails { TestGlobals.expect<Double?>(null).toBeLessThan(1.0) }
        fails { TestGlobals.expect<Double?>(null).not().toBeGreaterThan(1.0) }
        TestGlobals.expect(Double.NaN).not().toBeLessThan(1.0)
        TestGlobals.expect(1).toBeLessThanOrEqual(1.0)
    }

    @Test
    fun truthFollowsJavaScript() {
        for (value in listOf(null, false, "", 0, 0.0, Double.NaN)) {
            fails { TestGlobals.expect(value).toBeTruthy() }
            fails { TestGlobals.expect(value).not().toBeFalsy() }
            TestGlobals.expect(value).toBeFalsy()
            TestGlobals.expect(value).not().toBeTruthy()
        }
        for (value in listOf(true, "a", 1, -0.5, DoubleList())) {
            fails { TestGlobals.expect(value).toBeFalsy() }
            fails { TestGlobals.expect(value).not().toBeTruthy() }
            TestGlobals.expect(value).toBeTruthy()
            TestGlobals.expect(value).not().toBeFalsy()
        }
    }

    @Test
    fun equalityComparesContentAndTheSignOfZero() {
        fails { TestGlobals.expect(DoubleList(1.0)).not().toEqual(DoubleList(1.0)) }
        TestGlobals.expect(DoubleList(1.0)).not().toEqual(DoubleList(2.0))
        fails { TestGlobals.expect(-0.0).toBe(0.0) }
        fails { TestGlobals.expect(-0.0).toEqual(0.0) }
        TestGlobals.expect(Double.NaN).toBe(Double.NaN)
    }
}
