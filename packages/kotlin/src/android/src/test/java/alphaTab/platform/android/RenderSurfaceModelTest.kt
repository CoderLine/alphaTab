package alphaTab.platform.android

import alphaTab.rendering.RenderFinishedEventArgs
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Before
import org.junit.Test

class RenderSurfaceModelTest {
    private val model = RenderSurfaceModel()
    private val requested = ArrayList<String>()
    private val released = ArrayList<Any>()

    @Before
    fun setUp() {
        model.scale = 2.0
        model.requestRender = { requested.add(it) }
        model.releaseImage = { released.add(it) }
    }

    /** A partial of 100x50 units at the given position. */
    private fun partial(id: String, x: Double, y: Double) = RenderFinishedEventArgs().apply {
        this.id = id
        this.x = x
        this.y = y
        width = 100.0
        height = 50.0
        totalWidth = 200.0
        totalHeight = 500.0
    }

    private fun rendered(id: String) = partial(id, 0.0, 0.0).apply { renderResult = "image-$id" }

    private fun addColumn() {
        // a: 0..100 px, b: 100..200 px, c: 400..500 px (scale 2)
        model.add(partial("a", 0.0, 0.0))
        model.add(partial("b", 0.0, 50.0))
        model.add(partial("c", 0.0, 200.0))
    }

    @Test
    fun withoutViewportNothingIsRequested() {
        addColumn()
        assertEquals(emptyList<String>(), requested)
        assertEquals(400, model.contentWidth)
        assertEquals(1000, model.contentHeight)
    }

    @Test
    fun viewportRequestsVisiblePartialsOnce() {
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.setViewport(0f, 10f, 400f, 150f)
        assertEquals(listOf("a", "b"), requested)
    }

    @Test
    fun partialsAddedInsideTheViewportAreRequested() {
        model.setViewport(0f, 0f, 400f, 150f)
        addColumn()
        assertEquals(listOf("a", "b"), requested)
    }

    @Test
    fun scrollingAwayReleasesAndScrollingBackRequestsAgain() {
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.fill(rendered("a"))
        model.fill(rendered("b"))
        assertEquals(listOf("a", "b"), model.renderedResultIds)

        model.setViewport(0f, 380f, 400f, 150f)
        assertEquals(listOf("image-a", "image-b"), released)
        assertEquals(emptyList<String>(), model.renderedResultIds)
        assertEquals(listOf("a", "b", "c"), requested)

        model.setViewport(0f, 0f, 400f, 150f)
        assertEquals(listOf("a", "b", "c", "a", "b"), requested)
    }

    @Test
    fun partialsWithinOneViewportAroundTheViewportAreRequested() {
        addColumn()
        // between b and c, neither visible
        model.setViewport(0f, 220f, 400f, 100f)
        assertEquals(listOf("b", "c"), requested)

        // right of all partials, level with a and b
        model.setViewport(250f, 0f, 100f, 100f)
        assertEquals(listOf("b", "c", "a"), requested)
    }

    @Test
    fun bitmapsAreKeptUntilTheyLeaveTheRenderArea() {
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.fill(rendered("a"))
        model.fill(rendered("b"))

        // b is scrolled out of view but stays within one viewport height
        model.setViewport(0f, 210f, 400f, 100f)
        assertEquals(listOf<Any>("image-a"), released)
        assertEquals(listOf("b"), model.renderedResultIds)
        assertEquals(listOf("a", "b", "c"), requested)

        // c is rendered before it scrolls into view
        model.fill(rendered("c"))
        assertEquals(listOf("b", "c"), model.renderedResultIds)
    }

    @Test
    fun resultsArrivingOutsideTheRenderAreaAreReleased() {
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.setViewport(0f, 380f, 400f, 150f)
        val late = rendered("a")
        model.fill(late)
        assertEquals(listOf<Any>("image-a"), released)
        assertNull(late.renderResult)
        assertEquals(emptyList<String>(), model.renderedResultIds)
    }

    @Test
    fun clearingTheViewportReleasesEverythingUntilTheNextViewport() {
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.fill(rendered("a"))
        model.clearViewport()
        assertEquals(listOf<Any>("image-a"), released)

        // a request still in flight when the host detached
        model.fill(rendered("b"))
        assertEquals(listOf<Any>("image-a", "image-b"), released)

        requested.clear()
        model.setViewport(0f, 0f, 400f, 150f)
        assertEquals(listOf("a", "b"), requested)
    }

    @Test
    fun overflowExtendsTheContent() {
        addColumn()
        model.setOverflow(50.0, true)
        assertEquals(1100, model.contentHeight)
        model.setOverflow(30.0, false)
        assertEquals(460, model.contentWidth)
        model.setOverflow(0.0, true)
        assertEquals(400, model.contentWidth)
        assertEquals(1000, model.contentHeight)
    }

    @Test
    fun clearDropsPlaceholdersAndNotifies() {
        var changes = 0
        model.addChangeListener { changes++ }
        addColumn()
        model.setViewport(0f, 0f, 400f, 150f)
        model.fill(rendered("a"))
        val before = changes
        model.clear()
        assertEquals(0, model.placeholderCount)
        assertEquals(listOf<Any>("image-a"), released)
        assertEquals(before + 1, changes)
    }
}
