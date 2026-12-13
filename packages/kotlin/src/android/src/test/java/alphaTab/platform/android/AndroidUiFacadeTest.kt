package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.LayoutMode
import alphaTab.PlayerMode
import alphaTab.Settings
import alphaTab.asFlow
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.exporter.Gp7Exporter
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import alphaTab.updateSettings
import android.net.Uri
import android.os.Looper
import androidx.test.core.app.ApplicationProvider
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.flow.take
import kotlinx.coroutines.flow.toList
import kotlinx.coroutines.async
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeout
import kotlinx.coroutines.yield
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.File
import kotlin.coroutines.CoroutineContext

/** Runs the dispatched blocks only when the test asks for it. */
private class ManualDispatcher : CoroutineDispatcher() {
    private val _queue = ArrayList<Runnable>()

    override fun dispatch(context: CoroutineContext, block: Runnable) {
        _queue.add(block)
    }

    fun runAll() {
        while (_queue.isNotEmpty()) {
            _queue.removeAt(0).run()
        }
    }
}

/** A host with a fixed viewport, as a view or a composable would implement it. */
private class FakePort(var width: Int, var height: Int) : ScrollPort {
    override val viewportWidth: Int get() = width
    override val viewportHeight: Int get() = height
    override var scrollX: Int = 0
    override var scrollY: Int = 0
    val scrolls = ArrayList<String>()

    override fun scrollToX(offset: Int, durationMillis: Int) {
        scrolls.add("x=$offset/$durationMillis")
        scrollX = offset
    }

    override fun scrollToY(offset: Int, durationMillis: Int) {
        scrolls.add("y=$offset/$durationMillis")
        scrollY = offset
    }

    override fun stopScrolling() {
        scrolls.add("stop")
    }
}

/**
 * The facade with a fake host. The SVG engine renders on the main thread without native
 * libraries, so render requests and results are observable through the models.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AndroidUiFacadeTest {
    private lateinit var facade: AndroidUiFacade<Settings>
    private lateinit var api: AlphaTabApiBase<Settings>
    private var scoresLoaded = 0
    private var rendersStarted = 0
    private val errors = ArrayList<Throwable>()

    private val tex = "\\title \"Facade\" . " + (1..40).joinToString(" | ") { "C4.4 D4.4 E4.4 F4.4" }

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
        api.scoreLoaded.on { scoresLoaded++ }
        api.renderStarted.on { rendersStarted++ }
        api.error.on { errors.add(it) }
        idle()
    }

    @After
    fun tearDown() {
        if (::api.isInitialized) {
            api.destroy()
        }
    }

    private fun idle() {
        shadowOf(Looper.getMainLooper()).idle()
    }

    /** Lets the resize throttle (a coroutine delay) elapse. */
    private fun idleThrottle() {
        Thread.sleep(150)
        idle()
    }

    private val surface get() = facade.surface

    @Test
    fun theDefaultSoundFontIsTheAssetOfTheSoundFontArtifact() {
        val soundFont = facade.readDefaultSoundFont()
        assertNotNull(soundFont)
        val file = File("../../../alphatab/font/generaluser/default.sf3")
        assertEquals(file.length().toDouble(), soundFont!!.length, 0.0)
        assertEquals(file.readBytes().take(4).map { it.toDouble() }, (0 until 4).map { soundFont[it] })
    }

    @Test
    fun rendersOnlyOnceAttachedAndRequestsTheVisiblePartials() {
        api.tex(tex)
        idle()
        assertFalse(api.container.isVisible)

        // a short viewport: the partials within one viewport height around it are a part of the score
        val port = FakePort(800, 150)
        facade.attach(port, 1f)
        idle()
        idleThrottle()

        assertTrue(api.container.isVisible)
        assertEquals(800.0, api.container.width, 0.0)
        assertTrue(surface.renderSurface.placeholderCount > 1)
        val visible = surface.renderSurface.renderedResultIds
        assertTrue(visible.isNotEmpty())
        assertTrue(visible.size < surface.renderSurface.placeholderCount)
    }

    @Test
    fun detachReleasesBitmapsAndReattachRestoresWithoutReload() {
        api.tex(tex)
        val port = FakePort(800, 600)
        facade.attach(port, 1f)
        idle()
        idleThrottle()
        val visible = surface.renderSurface.renderedResultIds
        val renders = rendersStarted
        assertEquals(1, scoresLoaded)

        facade.detach(port)
        idle()
        assertFalse(surface.isAttached)
        assertFalse(api.container.isVisible)
        assertEquals(emptyList<String>(), surface.renderSurface.renderedResultIds)
        assertTrue(port.scrolls.contains("stop"))

        val next = FakePort(800, 600)
        facade.attach(next, 1f)
        idle()
        idleThrottle()
        assertEquals(visible, surface.renderSurface.renderedResultIds)
        assertEquals(renders, rendersStarted)
        assertEquals(1, scoresLoaded)
    }

    @Test
    fun detachOfAHostThatLostTheEngineIsANoOp() {
        api.tex(tex)
        val first = FakePort(800, 600)
        facade.attach(first, 1f)
        idle()
        idleThrottle()
        val second = FakePort(800, 600)
        facade.attach(second, 1f)
        idle()
        idleThrottle()
        assertTrue(first.scrolls.contains("stop"))
        val visible = surface.renderSurface.renderedResultIds
        assertTrue(visible.isNotEmpty())

        facade.detach(first)
        idle()
        assertTrue(surface.isAttached)
        assertTrue(api.container.isVisible)
        assertEquals(visible, surface.renderSurface.renderedResultIds)
        assertFalse(second.scrolls.contains("stop"))
    }

    @Test
    fun reattachWithAnotherWidthResizesWithoutReload() {
        api.tex(tex)
        val port = FakePort(800, 600)
        facade.attach(port, 1f)
        idle()
        idleThrottle()
        val renders = rendersStarted
        facade.detach(port)

        facade.attach(FakePort(500, 900), 1f)
        idle()
        idleThrottle()
        assertEquals(500.0, api.renderer.width, 0.0)
        assertTrue(rendersStarted > renders)
        assertEquals(1, scoresLoaded)
        assertTrue(surface.renderSurface.renderedResultIds.isNotEmpty())
    }

    @Test
    fun resizeEndsWithTheSizeOfTheNewLayout() {
        api.tex(tex)
        val port = FakePort(1600, 600)
        facade.attach(port, 1f)
        idle()
        idleThrottle()
        val wideHeight = surface.renderSurface.contentHeight

        // the partials of a resize report the previous height, the end of the render the new one
        port.width = 400
        surface.viewportChanged()
        idle()
        idleThrottle()
        assertEquals(400.0, api.renderer.width, 0.0)
        assertEquals(kotlin.math.ceil(api.canvasElement.height).toInt(), surface.renderSurface.contentHeight)
        assertTrue(surface.renderSurface.contentHeight > wideHeight)
    }

    @Test
    fun densityChangeOnAttachRerenders() {
        api.tex(tex)
        val port = FakePort(800, 600)
        facade.attach(port, 1f)
        idle()
        idleThrottle()
        val renders = rendersStarted
        facade.detach(port)

        facade.attach(FakePort(800, 600), 2f)
        idle()
        assertTrue(rendersStarted > renders)
        assertEquals(1, scoresLoaded)
        assertEquals(400.0, api.container.width, 0.0)
        facade.attach(FakePort(800, 600), 1f)
        idle()
    }

    @Test
    fun scrollingGoesThroughThePortInDevicePixels() {
        val port = FakePort(800, 600)
        facade.attach(port, 2f)
        idle()
        facade.scrollToY(api.container, 100.0, 300.0)
        facade.scrollToX(api.container, 10.0, 0.0)
        assertEquals(listOf("y=200/300", "x=20/0"), port.scrolls)
        assertEquals(100.0, api.container.scrollTop, 0.0)
        val offset = facade.getOffset(null, api.container)
        assertEquals(400.0, offset.w, 0.0)
        assertEquals(300.0, offset.h, 0.0)
        facade.attach(port, 1f)
        idle()
    }

    private fun scoreBytes(): ByteArray {
        val score = ScoreLoader.loadAlphaTex("\\title \"Bytes\" . C4.4 D4.4", api.settings)
        return Gp7Exporter().export(score, api.settings).buffer.asByteArray()
    }

    private fun loadAndCount(data: Any?): Boolean {
        val before = scoresLoaded
        val accepted = api.load(data)
        idle()
        if (accepted) {
            assertEquals("load of ${data?.javaClass}", before + 1, scoresLoaded)
            assertEquals("Bytes", api.score!!.title)
        }
        return accepted
    }

    @Test
    fun loadAcceptsAllBinarySources() {
        val bytes = scoreBytes()
        val file = File.createTempFile("alphaTab", ".gp").apply {
            writeBytes(bytes)
            deleteOnExit()
        }

        assertTrue(loadAndCount(bytes))
        assertTrue(loadAndCount(bytes.asUByteArray()))
        assertTrue(loadAndCount(Uint8Array(bytes)))
        assertTrue(loadAndCount(ByteArrayInputStream(bytes)))
        assertTrue(loadAndCount(Uri.fromFile(file)))
        assertTrue(loadAndCount(Uri.fromFile(file).toString()))
        val score: Score = api.score!!
        assertTrue(api.load(score))
        assertEquals(errors.toString(), 0, errors.size)
    }

    @Test
    fun loadRejectsUnsupportedSources() {
        assertFalse(api.load(42))
        assertFalse(api.load("not a uri"))
        assertFalse(api.load("ftp://example.com/song.gp"))
        assertFalse(api.load(null))
        assertEquals(0, scoresLoaded)
    }

    @Test
    fun loadErrorsReachTheErrorEvent() {
        assertTrue(api.load(Uri.fromFile(File("/does/not/exist.gp"))))
        idle()
        assertEquals(1, errors.size)
        assertEquals(0, scoresLoaded)
    }

    private fun scoreFile(title: String): Uri {
        val score = ScoreLoader.loadAlphaTex("\\title \"$title\" . C4.4 D4.4", api.settings)
        val file = File.createTempFile("alphaTab", ".gp").apply {
            writeBytes(Gp7Exporter().export(score, api.settings).buffer.asByteArray())
            deleteOnExit()
        }
        return Uri.fromFile(file)
    }

    @Test
    fun uriLoadsAreReadOnTheIoDispatcher() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        assertTrue(api.load(scoreFile("Late")))
        assertTrue(facade.isLoadPending)
        idle()
        assertEquals(0, scoresLoaded)

        io.runAll()
        idle()
        assertEquals(1, scoresLoaded)
        assertFalse(facade.isLoadPending)
    }

    @Test
    fun pendingUriLoadNeverOverwritesALaterTex() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        assertTrue(api.load(scoreFile("Late")))
        api.tex("\\title \"Tex\" . C4.4")
        assertFalse(facade.isLoadPending)
        io.runAll()
        idle()
        assertEquals("Tex", api.score!!.title)
        assertEquals(1, scoresLoaded)

        // the read completes and posts its result, then the app displays another score
        assertTrue(api.load(scoreFile("Late")))
        io.runAll()
        api.tex("\\title \"Tex\" . C4.4")
        idle()
        assertEquals("Tex", api.score!!.title)
        assertEquals(2, scoresLoaded)
        assertEquals(null, facade.restorableSource)
    }

    @Test
    fun pendingUriLoadNeverOverwritesALaterScore() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        val file = scoreFile("Late")
        assertTrue(api.load(file))
        val score = ScoreLoader.loadAlphaTex("\\title \"Score\" . C4.4", api.settings)
        api.renderScore(score)
        io.runAll()
        idle()
        assertSame(score, api.score)

        assertTrue(api.load(file))
        assertTrue(api.load(scoreBytes()))
        io.runAll()
        idle()
        assertEquals("Bytes", api.score!!.title)
        assertEquals(2, scoresLoaded)
    }

    @Test
    fun laterUriLoadWins() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        assertTrue(api.load(scoreFile("First")))
        assertTrue(api.load(scoreFile("Second")))
        io.runAll()
        idle()
        assertEquals("Second", api.score!!.title)
        assertEquals(1, scoresLoaded)
    }

    @Test
    fun uriSourcesAreRestorable() {
        val file = File.createTempFile("alphaTab", ".gp").apply {
            writeBytes(scoreBytes())
            deleteOnExit()
        }
        val uri = Uri.fromFile(file)
        api.load(uri)
        idle()
        assertEquals(uri.toString(), facade.restorableSource)

        api.load(scoreBytes())
        idle()
        assertEquals(null, facade.restorableSource)
    }

    @Test
    fun updateSettingsAppliesAndRendersOnce() {
        api.tex(tex)
        facade.attach(FakePort(800, 600), 1f)
        idle()
        idleThrottle()
        val renders = rendersStarted
        api.updateSettings { display.scale = 0.5 }
        idle()
        assertEquals(0.5, api.settings.display.scale, 0.0)
        assertEquals(renders + 1, rendersStarted)
    }

    @Test
    fun flowsReplayAndDeliverLaterEvents() = runBlocking {
        withTimeout(10_000) {
            api.tex(tex)
            idle()
            assertSame(api.score, api.scoreLoaded.asFlow().first())

            val collected = async { api.scoreLoaded.asFlow().take(2).toList() }
            // let the collector subscribe before the next load
            repeat(3) { yield() }
            api.tex(tex)
            val scores = collected.await()
            assertEquals(2, scores.size)
            assertNotSame(scores[0], scores[1])
            assertSame(api.score, scores[1])
        }
    }
}
