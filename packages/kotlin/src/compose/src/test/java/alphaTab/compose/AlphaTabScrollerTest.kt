package alphaTab.compose

import androidx.compose.ui.geometry.Offset
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AlphaTabScrollerTest {
    private fun scroller() = AlphaTabScroller().apply {
        setViewport(400, 300)
        setContentSize(1000, 2000)
    }

    @Test
    fun dragDeltasScrollAgainstTheFingerWithinTheContent() {
        val s = scroller()
        assertEquals(Offset(-100f, -50f), s.dispatchRawDelta(Offset(-100f, -50f)))
        assertEquals(100, s.scrollX)
        assertEquals(50, s.scrollY)

        // only the part up to the edge is consumed
        assertEquals(Offset(100f, 0f), s.dispatchRawDelta(Offset(500f, 0f)))
        assertEquals(0, s.scrollX)
        assertEquals(Offset(-600f, 0f), s.dispatchRawDelta(Offset(-5000f, 0f)))
        assertEquals(600, s.maxScrollX)
        assertEquals(1700, s.maxScrollY)
    }

    @Test
    fun canScrollReportsTheFreeDirections() {
        val s = scroller()
        assertTrue(s.canScroll(Offset(-1f, 0f)))
        assertFalse(s.canScroll(Offset(1f, 0f)))
        assertFalse(s.canScroll(Offset(0f, 1f)))
        s.dispatchRawDelta(Offset(-5000f, -5000f))
        assertFalse(s.canScroll(Offset(-1f, -1f)))
        assertTrue(s.canScroll(Offset(1f, 1f)))
    }

    @Test
    fun paddingExtendsTheScrollRangeAndIsTheContentOrigin() {
        val s = scroller()
        s.setPadding(10, 20, 30, 40)
        assertEquals(1000 + 40 - 400, s.maxScrollX)
        assertEquals(2000 + 60 - 300, s.maxScrollY)
        assertEquals(10, s.contentLeft)
        assertEquals(20, s.contentTop)
    }

    @Test
    fun theScoreIsLaidOutBetweenThePadding() {
        val s = AlphaTabScroller()
        s.setViewport(400, 300)
        s.setPadding(10, 20, 30, 40)
        assertEquals(360, s.viewportWidth)
        assertEquals(240, s.viewportHeight)

        // a score laid out for the viewport the engine sees fits without horizontal scrolling
        s.setContentSize(s.viewportWidth, 2000)
        assertEquals(0, s.maxScrollX)
        assertFalse(s.canScroll(Offset(-1f, 0f)))
    }

    @Test
    fun shrinkingContentClampsTheOffsets() {
        val s = scroller()
        s.dispatchRawDelta(Offset(-500f, -1500f))
        s.setContentSize(600, 500)
        assertEquals(200, s.scrollX)
        assertEquals(200, s.scrollY)
    }

    @Test
    fun restoredScrollWaitsForTheContent() {
        val s = AlphaTabScroller()
        s.setViewport(400, 300)
        s.restoreScroll(500, 900)
        assertEquals(0, s.scrollX)
        s.setContentSize(700, 600)
        assertEquals(300, s.scrollX)
        assertEquals(300, s.scrollY)
        s.setContentSize(1000, 2000)
        assertEquals(500, s.scrollX)
        assertEquals(900, s.scrollY)
        // applied once: later content changes keep the position
        s.setContentSize(1000, 2500)
        assertEquals(900, s.scrollY)
    }

    @Test
    fun scrollToWithoutHostOrDurationJumps() {
        val s = scroller()
        s.scrollToX(250, 300)
        s.scrollToY(1000, 0)
        assertEquals(250, s.scrollX)
        assertEquals(1000, s.scrollY)
    }
}
