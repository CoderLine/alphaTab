package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.Environment
import alphaTab.LayoutMode
import alphaTab.PlayerMode
import alphaTab.RenderEngineFactory
import alphaTab.Settings
import alphaTab.platform.hosted.IRenderImageAdapter
import alphaTab.platform.shim.PlatformBinding
import alphaTab.platform.svg.CssFontSvgCanvas
import alphaTab.rendering.RenderFinishedEventArgs
import alphaTab.rendering.utils.Bounds
import android.app.Activity
import android.os.Looper
import android.os.SystemClock
import android.view.MotionEvent
import android.view.ViewConfiguration
import android.view.ViewGroup
import android.widget.LinearLayout
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.Dispatchers
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.time.Duration

/** Keeps the SVG results as images, so the models show what a host would draw. */
private class RecordingImages : IRenderImageAdapter {
    var released = 0

    override fun create(result: RenderFinishedEventArgs): Any? = result.renderResult

    override fun release(image: Any?) {
        released++
    }
}

/**
 * The view host of an API object in a window. The SVG canvas renders on the main thread without
 * native libraries; registered as a raster engine, its results follow the render scale.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AlphaTabScrollSurfaceTest {
    private lateinit var facade: AndroidPlatformFacade<Settings>
    private lateinit var api: AlphaTabApiBase<Settings>
    private lateinit var activity: Activity
    private lateinit var root: LinearLayout

    private val tex = "\\title \"Host\" . " + (1..40).joinToString(" | ") { "C4.4 D4.4 E4.4 F4.4" }

    @Before
    fun setUp() {
        Environment.renderEngines.set(RASTER_ENGINE, RenderEngineFactory(true) { CssFontSvgCanvas() })
        val settings = Settings().apply {
            core.engine = RASTER_ENGINE
            core.useWorkers = false
            player.playerMode = PlayerMode.Disabled
            display.layoutMode = LayoutMode.Page
        }
        facade = AndroidPlatformFacade(ApplicationProvider.getApplicationContext())
        facade.ioDispatcher = Dispatchers.Unconfined
        api = AlphaTabApiBase(PlatformBinding(facade) { it }, settings)
        activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        root = LinearLayout(activity).apply { orientation = LinearLayout.VERTICAL }
        activity.setContentView(root, ViewGroup.LayoutParams(800, 1200))
        idle()
    }

    @After
    fun tearDown() {
        api.destroy()
    }

    private fun idle() {
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Lets the resize throttle (a coroutine delay) and the deferred render requests elapse. */
    private fun idleThrottle() {
        Thread.sleep(150)
        idle()
    }

    private val model get() = api.surface.renderSurface

    private fun shownImages(): Int = (0 until model.count.toInt()).count { model.imageAt(it.toDouble()) != null }

    /** The placeholders in the render area of the host (the viewport and one viewport around it) without image. */
    private fun blankVisiblePartials(): List<Int> {
        val s = api.surface
        val w = s.viewportWidth
        val h = s.viewportHeight
        val left = s.scrollLeft - s.contentLeft - w
        val top = s.scrollTop - s.contentTop - h
        return (0 until model.count.toInt()).filter {
            model.intersects(it.toDouble(), left, top, left + 3 * w, top + 3 * h) && model.imageAt(it.toDouble()) == null
        }
    }

    /** The number of placeholders showing the image of the current layout and render scale. */
    private fun renderedImages(): Int = (0 until model.count.toInt()).count {
        model.imageAt(it.toDouble()) != null && !model.isImageStale(it.toDouble())
    }

    private fun show(
        width: Int,
        height: Int,
        images: IRenderImageAdapter = RecordingImages(),
        configure: AlphaTabScrollSurface.() -> Unit = {}
    ): AlphaTabScrollSurface {
        val view = AlphaTabScrollSurface(activity, images)
        view.configure()
        view.bind(api.surface)
        root.addView(view, LinearLayout.LayoutParams(width, height))
        idle()
        idleThrottle()
        return view
    }

    private val density get() = activity.resources.displayMetrics.density

    @Test
    fun theScoreIsLaidOutBetweenThePadding() {
        api.tex(tex)
        val view = show(800, 600) { setPadding(10, 10, 10, 10) }
        assertTrue(renderedImages() > 0)

        assertEquals((800 - 20) / density.toDouble(), api.renderer.width, 0.5)
        assertFalse("no horizontal scrolling", view.canScrollHorizontally(1))
        assertTrue(view.canScrollVertically(1))
    }

    @Test
    fun aViewThatLostTheSurfaceDoesNotDetachIt() {
        api.tex(tex)
        val firstImages = RecordingImages()
        val first = show(800, 500, firstImages)
        val second = show(800, 500)
        assertTrue(api.surface.isAttached)
        assertTrue("the images of the previous host are released through its adapter", firstImages.released > 0)
        val shown = renderedImages()
        assertTrue(shown > 0)

        root.removeView(first)
        idle()
        assertTrue(api.surface.isAttached)
        assertEquals(shown, renderedImages())

        root.removeView(second)
        idle()
        assertFalse(api.surface.isAttached)
    }

    @Test
    fun aViewThatLostTheSurfaceStopsObservingIt() {
        api.tex(tex)
        val first = show(800, 500)
        val second = show(800, 500)
        shadowOf(first).clearWasInvalidated()
        shadowOf(second).clearWasInvalidated()

        // a new layout replaces every partial the models hold
        api.render()
        idle()
        idleThrottle()
        assertTrue(shadowOf(second).wasInvalidated())
        assertFalse(shadowOf(first).wasInvalidated())
    }

    @Test
    @Suppress("DEPRECATION")
    fun theLegacyScrollContainerScrollsTheViewInDevicePixels() {
        api.tex(tex)
        val view = show(800, 300)
        val uiFacade = api.uiFacade
        val scroll = uiFacade.getScrollContainer()
        uiFacade.scrollToY(scroll, 100.0, 0.0)
        assertEquals((100 * density).toInt(), view.scrollY)
        assertEquals(100.0, scroll.scrollTop, 0.5)
        uiFacade.scrollToX(scroll, 10.0, 0.0)
        assertEquals("the score fits the width", 0, view.scrollX)
    }

    @Test
    fun renderingAgainKeepsTheScrollOffset() {
        api.tex(tex)
        val view = show(800, 300)
        view.scrollTo(0, 300)
        idle()
        assertTrue(view.canScrollVertically(1))

        api.render()
        idle()
        idleThrottle()
        assertEquals(300, view.scrollY)
    }

    @Test
    fun theLastPartIsFullyVisibleAtTheEndOfTheScore() {
        api.tex(tex)
        val view = show(800, 300)
        api.surface.scrollToY(100000.0, 0.0)
        idle()
        assertTrue(view.scrollY > 0)
        assertFalse(view.canScrollVertically(1))

        val last = model.boundsInto(model.count - 1, Bounds())
        assertTrue(last.y >= view.scrollY)
        assertTrue(last.y + last.h <= view.scrollY + view.height)
    }

    @Test
    fun aDensityChangeReattachesWithoutBlankPartials() {
        api.tex(tex)
        val view = show(800, 600)
        val oldScale = api.surface.renderScale
        assertTrue(shownImages() > 0)

        RuntimeEnvironment.setQualifiers("+xhdpi")
        view.dispatchConfigurationChanged(RuntimeEnvironment.getApplication().resources.configuration)
        assertEquals(2.0, api.surface.renderScale, 0.0)
        assertTrue(oldScale != api.surface.renderScale)
        assertTrue(api.surface.isAttached)
        assertTrue(shownImages() > 0)
        assertEquals("stale images stay until their replacements arrive", emptyList<Int>(), blankVisiblePartials())

        idleThrottle()
        idleThrottle()
        assertEquals(emptyList<Int>(), blankVisiblePartials())
        for (i in 0 until model.count.toInt()) {
            if (model.imageAt(i.toDouble()) != null) {
                assertFalse("partial $i is rendered at the new density", model.isImageStale(i.toDouble()))
            }
        }
    }

    @Test
    fun aDestroyedApiObjectDetachesTheView() {
        api.tex(tex)
        val view = show(800, 600)
        assertTrue(view.canScrollVertically(1))
        api.destroy()
        idle()
        assertFalse(api.surface.isAttached)
        assertFalse("the view no longer shows the surface", view.canScrollVertically(1))
    }

    @Test
    fun anEngineTheViewCannotDrawReportsOneError() {
        val errors = ArrayList<Throwable>()
        api.error.on { errors.add(it) }
        api.tex(tex)
        val view = show(800, 600, AndroidRenderImages)
        assertEquals(1, errors.size)
        assertTrue(errors[0].message!!.contains("\"$RASTER_ENGINE\""))

        view.scrollTo(0, 2000)
        idle()
        view.scrollTo(0, 0)
        idle()
        idleThrottle()
        assertEquals("visibility changes request nothing of the layout again", 1, errors.size)
        assertEquals(0, shownImages())
    }

    /** The pointer events the surface received, in alphaTab units rounded to pixels of the view. */
    private fun recordPointer(): MutableList<String> {
        val log = ArrayList<String>()
        fun record(kind: String, x: Double, y: Double) {
            log.add("$kind ${Math.round(x * density)},${Math.round(y * density)}")
        }
        api.surface.pointerPressed.on { record("down", it.x, it.y) }
        api.surface.pointerMoved.on { record("move", it.x, it.y) }
        api.surface.pointerReleased.on { record("up", it.x, it.y) }
        return log
    }

    private fun AlphaTabScrollSurface.touch(action: Int, x: Float, y: Float) {
        val now = SystemClock.uptimeMillis()
        val event = MotionEvent.obtain(now, now, action, x, y, 0)
        dispatchTouchEvent(event)
        event.recycle()
    }

    private fun elapse(millis: Int) {
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(millis.toLong()))
    }

    @Test
    fun holdingForTheTimeOfTheSystemStartsASelection() {
        api.tex(tex)
        val view = show(800, 600)
        val log = recordPointer()
        view.touch(MotionEvent.ACTION_DOWN, 100f, 120f)
        elapse(ViewConfiguration.getLongPressTimeout() - 1)
        assertEquals(emptyList<String>(), log)
        elapse(1)
        assertEquals(listOf("down 100,120"), log)

        view.touch(MotionEvent.ACTION_MOVE, 300f, 120f)
        view.touch(MotionEvent.ACTION_UP, 310f, 120f)
        elapse(1000)
        assertEquals("the touch is no tap", listOf("down 100,120", "move 300,120", "up 310,120"), log)
        assertEquals("the drag does not scroll", 0, view.scrollY)
    }

    @Test
    fun theHoldTimeOfTheSettingsIsReadAtTheTouch() {
        api.tex(tex)
        val view = show(800, 600)
        val log = recordPointer()
        val system = ViewConfiguration.getLongPressTimeout()
        for (time in listOf(system / 2, system * 2)) {
            log.clear()
            api.settings.player.touchHoldTimeInMilliseconds = time.toDouble()
            view.touch(MotionEvent.ACTION_DOWN, 100f, 120f)
            api.settings.player.touchHoldTimeInMilliseconds = null
            elapse(time - 1)
            assertEquals(emptyList<String>(), log)
            elapse(1)
            assertEquals(listOf("down 100,120"), log)
            view.touch(MotionEvent.ACTION_UP, 100f, 120f)
            elapse(1000)
            assertEquals(listOf("down 100,120", "up 100,120"), log)
        }

        // released before the longer time it is a tap
        log.clear()
        api.settings.player.touchHoldTimeInMilliseconds = system * 2.0
        view.touch(MotionEvent.ACTION_DOWN, 100f, 120f)
        elapse(system + 1)
        view.touch(MotionEvent.ACTION_UP, 100f, 120f)
        elapse(1000)
        assertEquals(listOf("down 100,120", "up 100,120"), log)
    }

    @Test
    fun holdingWithoutMovingIsNoClick() {
        api.tex(tex)
        val view = show(800, 600)
        val canClick = ArrayList<Boolean>()
        api.surface.pointerReleased.on { canClick.add(it.canClick) }
        for (time in listOf(ViewConfiguration.getLongPressTimeout() + 1, 0)) {
            view.touch(MotionEvent.ACTION_DOWN, 100f, 120f)
            elapse(time)
            view.touch(MotionEvent.ACTION_UP, 100f, 120f)
            elapse(1000)
        }
        assertEquals(listOf(false, true), canClick)
    }

    @Test
    fun aSwipeScrollsWithoutASelection() {
        api.tex(tex)
        val view = show(800, 300)
        val log = recordPointer()
        view.touch(MotionEvent.ACTION_DOWN, 100f, 250f)
        view.touch(MotionEvent.ACTION_MOVE, 100f, 150f)
        elapse(1000)
        view.touch(MotionEvent.ACTION_MOVE, 100f, 100f)
        view.touch(MotionEvent.ACTION_CANCEL, 100f, 100f)
        elapse(1000)
        assertEquals(emptyList<String>(), log)
        assertTrue(view.scrollY > 0)
    }

    private companion object {
        const val RASTER_ENGINE = "svg-raster-test"
    }
}
