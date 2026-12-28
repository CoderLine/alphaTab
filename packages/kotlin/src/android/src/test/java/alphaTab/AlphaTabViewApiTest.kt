package alphaTab

import alphaTab.platform.android.AndroidEnvironment
import alphaTab.platform.android.AndroidPlatformFacade
import alphaTab.platform.svg.CssFontSvgCanvas
import android.app.Activity
import android.os.Looper
import android.view.View
import android.widget.FrameLayout
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.setViewTreeViewModelStoreOwner
import net.alphatab.R
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

private const val VIEW_ID = 4711

/**
 * An engine of the app set as [AlphaTabView.api]: the order of the calls and the lifetime of the
 * replaced engine. The views are in no window, so nothing renders.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AlphaTabViewApiTest {
    private class Owner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    private val owner = Owner()
    private val appEngines = ArrayList<AlphaTabApiBase<AlphaTabView>>()
    private lateinit var activity: Activity
    private lateinit var defaultEngine: RenderEngineFactory

    @Before
    fun setUp() {
        activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        try {
            AndroidEnvironment.initializeAndroid(activity)
        } catch (_: UnsatisfiedLinkError) {
            // alphaSkia has no native library on the test JVM; it is replaced as default engine below
        }
        defaultEngine = Environment.renderEngines.get("default")!!
        Environment.renderEngines.set("default", RenderEngineFactory(true) { CssFontSvgCanvas() })
    }

    @After
    fun tearDown() {
        owner.viewModelStore.clear()
        appEngines.forEach { it.destroy() }
        Environment.renderEngines.set("default", defaultEngine)
    }

    private fun idle() {
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** A view below a `ViewModelStoreOwner`, like the one of each activity instance. */
    private fun createView(id: Int = VIEW_ID, tex: String? = null): AlphaTabView {
        val attributes = Robolectric.buildAttributeSet().addAttribute(R.attr.alphaTabPlayerMode, "disabled")
        if (tex != null) {
            attributes.addAttribute(R.attr.alphaTabTex, tex)
        }
        val view = AlphaTabView(activity, attributes.build())
        view.id = id
        val parent = FrameLayout(activity)
        parent.setViewTreeViewModelStoreOwner(owner)
        parent.addView(view)
        return view
    }

    private fun createAppEngine(): AlphaTabApiBase<AlphaTabView> {
        val settings = Settings().apply {
            core.useWorkers = false
            player.playerMode = PlayerMode.Disabled
        }
        return AlphaTabView.createApi(activity, settings).also { appEngines.add(it) }
    }

    private fun displayedTex(api: AlphaTabApiBase<AlphaTabView>): Any? = api.sources.displayedSource?.value

    /** A destroyed engine ignores loads. */
    private fun isDestroyed(api: AlphaTabApiBase<AlphaTabView>): Boolean {
        val before = api.score
        api.load(AlphaTabSource.tex("C4.1"))
        idle()
        return api.score === before
    }

    private fun handlesAudioFocus(api: AlphaTabApiBase<AlphaTabView>): Boolean =
        (api.platform as AndroidPlatformFacade<*>).handleAudioFocus

    @Test
    fun aSourceSetBeforeTheEngineApplies() {
        val api = createAppEngine()
        val view = createView()
        view.source = AlphaTabSource.tex("C4.4")
        view.trackSelection = TrackSelection.all
        view.api = api
        idle()
        assertEquals("C4.4", displayedTex(api))
        assertTrue(api.sources.tracks.isAll)
    }

    @Test
    fun aSourceSetAfterTheEngineApplies() {
        val api = createAppEngine()
        val view = createView()
        view.api = api
        view.source = AlphaTabSource.tex("C4.4")
        view.trackSelection = TrackSelection.all
        idle()
        assertEquals("C4.4", displayedTex(api))
        assertTrue(api.sources.tracks.isAll)
    }

    @Test
    fun theSourceOfTheAttributesAppliesAndLoadsOnce() {
        val api = createAppEngine()
        var scoresLoaded = 0
        api.scoreLoaded.on { scoresLoaded++ }
        createView(tex = "C4.4").api = api
        idle()
        assertEquals("C4.4", displayedTex(api))

        createView(tex = "C4.4").api = api
        idle()
        assertEquals(1, scoresLoaded)
    }

    @Test
    fun withoutSourceTheEngineKeepsItsScoreAndTracks() {
        val api = createAppEngine()
        val first = createView()
        first.api = api
        first.source = AlphaTabSource.tex("C4.4")
        first.trackSelection = TrackSelection.all
        idle()
        val score = api.score

        createView().api = api
        idle()
        assertSame(score, api.score)
        assertTrue(api.sources.tracks.isAll)
    }

    @Test
    fun theReplacedEngineOfTheViewModelStoreIsDestroyed() {
        val view = createView()
        val own = view.api
        assertSame(own, createView().api)

        view.api = createAppEngine()
        assertTrue(isDestroyed(own))

        val next = createView().api
        assertNotSame(own, next)
        assertFalse(isDestroyed(next))
    }

    @Test
    fun theReplacedEngineOfAViewWithoutIdIsDestroyed() {
        val view = createView(id = View.NO_ID)
        val own = view.api
        view.api = createAppEngine()
        assertTrue(isDestroyed(own))
    }

    @Test
    fun aReplacedEngineOfTheAppIsNotDestroyed() {
        val first = createAppEngine()
        val view = createView()
        view.api = first
        view.api = createAppEngine()
        assertFalse(isDestroyed(first))
    }

    @Test
    fun onlyAnExplicitAudioFocusSettingAppliesToTheEngine() {
        val view = createView()
        view.handleAudioFocus = false
        val api = createAppEngine()
        view.api = api
        assertFalse(handlesAudioFocus(api))

        createView().api = api
        assertFalse(handlesAudioFocus(api))
    }
}
