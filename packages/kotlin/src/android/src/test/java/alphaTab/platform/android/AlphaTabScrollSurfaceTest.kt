package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.LayoutMode
import alphaTab.PlayerMode
import alphaTab.Settings
import android.app.Activity
import android.os.Looper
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
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/** The view host of an engine in a window, with the SVG engine rendering on the main thread. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AlphaTabScrollSurfaceTest {
    private lateinit var facade: AndroidUiFacade<Settings>
    private lateinit var api: AlphaTabApiBase<Settings>
    private lateinit var activity: Activity
    private lateinit var root: LinearLayout

    private val tex = "\\title \"Host\" . " + (1..40).joinToString(" | ") { "C4.4 D4.4 E4.4 F4.4" }

    @Before
    fun setUp() {
        val settings = Settings().apply {
            core.engine = "svg"
            core.useWorkers = false
            player.playerMode = PlayerMode.Disabled
            display.layoutMode = LayoutMode.Page
        }
        facade = AndroidUiFacade(ApplicationProvider.getApplicationContext()) { it }
        facade.ioDispatcher = Dispatchers.Unconfined
        api = AlphaTabApiBase(facade, settings)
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

    /** Lets the resize throttle (a coroutine delay) elapse. */
    private fun idleThrottle() {
        Thread.sleep(150)
        idle()
    }

    private fun show(width: Int, height: Int, configure: AlphaTabScrollSurface.() -> Unit = {}): AlphaTabScrollSurface {
        val view = AlphaTabScrollSurface(activity)
        view.configure()
        view.bind(facade.surface)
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
        assertTrue(facade.surface.renderSurface.renderedResultIds.isNotEmpty())

        assertEquals((800 - 20) / density.toDouble(), api.renderer.width, 0.5)
        assertFalse("no horizontal scrolling", view.canScrollHorizontally(1))
        assertTrue(view.canScrollVertically(1))
    }

    @Test
    fun aViewThatLostItsEngineDoesNotDetachIt() {
        api.tex(tex)
        val first = show(800, 500)
        val second = show(800, 500)
        assertTrue(facade.surface.isAttached)
        val visible = facade.surface.renderSurface.renderedResultIds
        assertTrue(visible.isNotEmpty())

        root.removeView(first)
        idle()
        assertTrue(facade.surface.isAttached)
        assertTrue(api.container.isVisible)
        assertEquals(visible, facade.surface.renderSurface.renderedResultIds)

        root.removeView(second)
        idle()
        assertFalse(facade.surface.isAttached)
    }

    @Test
    fun aViewThatLostItsEngineStopsObservingIt() {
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
}
