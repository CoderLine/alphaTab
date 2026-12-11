package alphaTab.platform.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class CursorModelTest {
    private var now = 0L
    private val model = CursorModel { now }.apply { scale = 2.0 }

    private fun millis(ms: Long) = ms * 1_000_000L

    @Test
    fun placementSetsBoundsWithoutAnimation() {
        model.show()
        model.placeBeatCursor(10.0, 5.0, 1.0, 20.0)
        assertTrue(model.hasBeatCursor)
        assertEquals(20f, model.beatCursorX(millis(100)))
        assertEquals(10f, model.beatCursorTop)
        assertEquals(50f, model.beatCursorBottom)
        assertEquals(6f, model.beatCursorWidth)
        assertFalse(model.isBeatCursorAnimating(now))
    }

    @Test
    fun transitionInterpolatesLinearlyFromTheCurrentPosition() {
        model.placeBeatCursor(10.0, 0.0, 1.0, 20.0)
        now = millis(1000)
        model.transitionBeatCursorTo(100.0, 60.0)
        assertEquals(20f, model.beatCursorStartX)
        assertEquals(120f, model.beatCursorTargetX)
        assertEquals(70f, model.beatCursorX(millis(1050)))
        assertTrue(model.isBeatCursorAnimating(millis(1050)))
        assertEquals(120f, model.beatCursorX(millis(1200)))
        assertFalse(model.isBeatCursorAnimating(millis(1100)))

        // a new transition starts where the cursor is
        now = millis(1050)
        model.transitionBeatCursorTo(0.0, 30.0)
        assertEquals(70f, model.beatCursorStartX)
        assertEquals(60f, model.beatCursorX(millis(1051)))
    }

    @Test
    fun stopKeepsTheCurrentPosition() {
        model.placeBeatCursor(0.0, 0.0, 1.0, 20.0)
        model.transitionBeatCursorTo(100.0, 50.0)
        now = millis(40)
        model.stopBeatCursor()
        assertEquals(40f, model.beatCursorX(millis(500)))
        assertFalse(model.isBeatCursorAnimating(millis(41)))
    }

    @Test
    fun selectionAndBarCursorAreInContentPixels() {
        model.show()
        model.placeBarCursor(1.0, 2.0, 3.0, 4.0)
        model.addSelection(10.0, 0.0, 5.0, 5.0)
        model.addSelection(0.0, 10.0, 5.0, 5.0)
        val bar = model.barCursor!!
        assertEquals(listOf(2f, 4f, 8f, 12f), listOf(bar.left, bar.top, bar.right, bar.bottom))
        assertEquals(2, model.selection.size)
        assertEquals(20f, model.selection[0].left)
        model.clearSelection()
        assertEquals(0, model.selection.size)

        model.hide()
        assertFalse(model.isVisible)
        assertEquals(null, model.barCursor)
    }

    @Test
    fun listenersAreNotifiedAndRemovable() {
        var changes = 0
        val remove = model.addChangeListener { changes++ }
        model.placeBarCursor(0.0, 0.0, 1.0, 1.0)
        remove()
        model.placeBarCursor(0.0, 0.0, 1.0, 1.0)
        assertEquals(1, changes)
    }
}
