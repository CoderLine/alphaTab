package alphaTab.platform.android

import alphaTab.AlphaTabApiBase
import alphaTab.LayoutMode
import alphaTab.PlayerMode
import alphaTab.Settings
import alphaTab.AlphaTabSource
import alphaTab.TrackSelection
import alphaTab.asFlow
import alphaTab.open
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.exporter.Gp7Exporter
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import alphaTab.platform.shim.PlatformBinding
import android.content.Context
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

/**
 * The platform services without a host: the data sources of `load`, their reads on the I/O
 * dispatcher and the event flows. The SVG engine renders on the main thread without native
 * libraries.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AndroidPlatformFacadeTest {
    private lateinit var facade: AndroidPlatformFacade<Settings>
    private lateinit var api: AlphaTabApiBase<Settings>
    private var scoresLoaded = 0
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
        facade = AndroidPlatformFacade(ApplicationProvider.getApplicationContext())
        facade.ioDispatcher = Dispatchers.Unconfined
        api = AlphaTabApiBase(PlatformBinding(facade) { it }, settings)
        api.scoreLoaded.on { scoresLoaded++ }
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
    fun theDefaultSoundFontIsTheAssetOfTheSoundFontArtifact() {
        val soundFont = facade.readDefaultSoundFont()
        assertNotNull(soundFont)
        val file = File("../../../alphatab/font/generaluser/default.sf3")
        assertEquals(file.length().toDouble(), soundFont!!.length, 0.0)
        assertEquals(file.readBytes().take(4).map { it.toDouble() }, (0 until 4).map { soundFont[it] })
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
        assertFalse(api.load(""))
        assertFalse(api.load("ftp://example.com/song.gp"))
        assertFalse(api.load("//example.com/song.gp"))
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
    fun openSourcesAreOpenedOnTheIoDispatcher() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        val bytes = scoreBytes()
        var opened = 0
        assertTrue(api.load(AlphaTabSource.open {
            opened++
            ByteArrayInputStream(bytes)
        }))
        assertTrue(facade.isLoadPending)
        idle()
        assertEquals(0, opened)

        io.runAll()
        idle()
        assertEquals(1, opened)
        assertEquals(1, scoresLoaded)
    }

    @Test
    fun aLaterScoreCancelsThePendingRead() {
        val io = ManualDispatcher()
        facade.ioDispatcher = io
        assertTrue(api.load(scoreFile("Late")))
        api.tex("\\title \"Tex\" . C4.4")
        assertFalse(facade.isLoadPending)
        io.runAll()
        idle()
        assertEquals("Tex", api.score!!.title)
        assertEquals(1, scoresLoaded)
    }

    @Test
    fun assetSourcesAreReadFromTheAssets() {
        assertTrue(api.loadSource(AlphaTabSource.asset("missing/song.gp")) { null })
        idle()
        assertEquals(1, errors.size)
        assertEquals(0, scoresLoaded)
        val asset = AndroidDataSource.assetUri("/a/b c.gp")
        assertEquals("file", asset.scheme)
        assertEquals("/android_asset/a/b c.gp", asset.path)
    }

    @Test
    fun urisWithoutSchemeAreReadFromTheAssets() {
        val context = ApplicationProvider.getApplicationContext<Context>()
        val expected = facade.readDefaultSoundFont()!!.length
        val path = "alphaTab/default.sf3"
        assertEquals(expected, AndroidDataSource.reader(context, path)!!().length, 0.0)
        assertEquals(expected, AndroidDataSource.reader(context, Uri.parse(path))!!().length, 0.0)

        val special = AndroidDataSource.resolve(Uri.parse("scores/Song #1, 100%?.gp"))!!
        assertEquals("file", special.scheme)
        assertEquals("/android_asset/scores/Song #1, 100%?.gp", special.path)

        assertTrue(api.loadSource(AlphaTabSource.url("missing/song.gp")) { null })
        idle()
        assertEquals(1, errors.size)
        assertEquals(0, scoresLoaded)
    }

    @Test
    fun absolutePathsAreReadFromTheFileSystem() {
        val file = File.createTempFile("Song #1, 100% ", ".gp").apply {
            writeBytes(scoreBytes())
            deleteOnExit()
        }
        assertTrue(loadAndCount(file.absolutePath))
        assertEquals(errors.toString(), 0, errors.size)
    }

    @Test
    fun failedSoundFontReadsReachBothErrorEvents() {
        val soundFontErrors = ArrayList<Throwable>()
        api.soundFontLoadFailed.on { soundFontErrors.add(it) }
        api.settings.player.playerMode = PlayerMode.EnabledExternalMedia
        api.updateSettings()
        idle()

        assertTrue(api.loadSoundFont(AndroidDataSource.assetUri("missing/sound.sf2")))
        idle()
        assertEquals(errors.toString(), 1, errors.size)
        assertEquals(1, soundFontErrors.size)
        assertSame(errors[0], soundFontErrors[0])
    }

    @Test
    fun theAppliedSourceIsDisplayedUntilTheAppLoadsAnother() {
        val file = File.createTempFile("alphaTab", ".gp").apply {
            writeBytes(scoreBytes())
            deleteOnExit()
        }
        val source = AlphaTabSource.url(Uri.fromFile(file).toString())
        api.sources.apply(source, TrackSelection.first)
        idle()
        assertEquals(1, scoresLoaded)
        assertSame(source, api.sources.displayedSource)

        api.load(scoreBytes())
        idle()
        assertEquals(null, api.sources.displayedSource)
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
