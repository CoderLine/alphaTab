package alphaTab.platform.jvm

import alphaTab.EventEmitter
import alphaTab.EventEmitterOfT
import alphaTab.IEventEmitter
import alphaTab.IEventEmitterOfT
import alphaTab.PlayerMode
import alphaTab.Settings
import alphaTab.TestPlatformPartials
import alphaTab.alphaSynth.platform.HeadlessAudioOutput
import alphaTab.collections.DoubleDoubleMap
import alphaTab.core.ecmaScript.Float32Array
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.importer.ScoreLoader
import alphaTab.midi.AlphaSynthMidiFileHandler
import alphaTab.midi.MidiFile
import alphaTab.midi.MidiFileGenerator
import alphaTab.model.BackingTrack
import alphaTab.AlphaTabError
import alphaTab.synth.AlphaSynth
import alphaTab.synth.AudioExportChunk
import alphaTab.synth.ISynthAudioDevice
import alphaTab.synth.SynthAudioSink
import alphaTab.synth.createWithAudioDevice
import alphaTab.synth.AudioExportOptions
import alphaTab.synth.BackingTrackSyncPoint
import alphaTab.synth.IAlphaSynth
import alphaTab.synth.IAudioExporterWorker
import alphaTab.synth.IBackingTrackSynthOutput
import alphaTab.synth.ISynthOutputDevice
import alphaTab.synth.PlayerState
import alphaTab.synth.PlayerStateChangedEventArgs
import alphaTab.synth.PositionChangedEventArgs
import alphaTab.synth.ExternalMediaSynthOutput
import alphaTab.synth.IExternalMediaHandler
import alphaTab.synth.player.SynthPlayerFactory
import alphaTab.synth.player.SynthPlayerAdapter
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Deferred
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.async
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * The UI thread of the tests: actions posted by the synthesis threads run on the test thread while
 * it pumps.
 */
internal class NativeSynthTestLoop {
    private val _queue = LinkedBlockingQueue<() -> Unit>()

    fun post(action: () -> Unit) {
        _queue.add(action)
    }

    fun runUntil(timeoutMs: Long = 10000, condition: () -> Boolean): Boolean {
        val start = System.nanoTime()
        while (!condition()) {
            val left = timeoutMs - (System.nanoTime() - start) / 1_000_000
            if (left <= 0) {
                return false
            }
            _queue.poll(min(left, 20), TimeUnit.MILLISECONDS)?.invoke()
        }
        return true
    }

    fun runFor(ms: Long) {
        runUntil(ms) { false }
    }

    /** Runs [block] on this thread and pumps until it completes; the awaited replies resume it here. */
    @OptIn(ExperimentalCoroutinesApi::class)
    fun <T> await(block: suspend () -> T): T {
        val deferred: Deferred<T> = CoroutineScope(Dispatchers.Unconfined).async { block() }
        assertTrue("task did not complete", runUntil { deferred.isCompleted })
        return deferred.getCompleted()
    }
}

/** An output device of [NativeSynthHeadlessDevice]. */
internal class NativeSynthTestOutputDevice(
    override val deviceId: String,
    override val label: String,
    override val isDefault: Boolean
) : ISynthOutputDevice

/** An audio device pulling the ring in real time without playing it. */
internal class NativeSynthHeadlessDevice(sink: SynthAudioSink, sampleRate: Int) : ISynthAudioDevice {
    private val _output = HeadlessAudioOutput(sink, sampleRate.toDouble(), 512)

    @Volatile
    var peak: Float = 0f

    var closed = false

    init {
        _output.quantumRendered = { buffer, frames ->
            for (i in 0 until frames * 2) {
                peak = max(peak, abs(buffer[i]))
            }
        }
        _output.start()
    }

    var selected: ISynthOutputDevice? = null

    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<ISynthOutputDevice> =
        alphaTab.collections.List(
            NativeSynthTestOutputDevice("headless", "Headless", true),
            NativeSynthTestOutputDevice("second", "Second", false)
        )

    override suspend fun setOutputDevice(device: ISynthOutputDevice?) {
        selected = device
    }

    override suspend fun getOutputDevice(): ISynthOutputDevice? = selected

    override fun close() {
        closed = true
        _output.close()
    }
}

/**
 * A synthesizer player built like `AndroidUiFacade` builds it, on headless devices, with the
 * events it raised.
 */
internal class NativeSynthTestRig(outputLatencyFrames: Int = 0) : AutoCloseable {
    val loop = NativeSynthTestLoop()
    var device: NativeSynthHeadlessDevice? = null
    val outputs = JavaSynthPlayerOutputFactory(loop::post) { sink, sampleRate ->
        sink.outputLatencyFrames = outputLatencyFrames
        val d = NativeSynthHeadlessDevice(sink, sampleRate)
        device = d
        d
    }
    val player: IAlphaSynth = SynthPlayerFactory.createPlayer(outputs, Settings())
    val states = ArrayList<PlayerStateChangedEventArgs>()
    val positions = ArrayList<PositionChangedEventArgs>()
    var finished = 0
    var soundFontsLoaded = 0
    var readyForPlayback = 0

    init {
        player.stateChanged.on { states.add(it) }
        player.positionChanged.on { positions.add(it) }
        player.finished.on { finished++ }
        player.soundFontLoaded.on { soundFontsLoaded++ }
        player.readyForPlayback.on { readyForPlayback++ }
    }

    fun load(tex: String, soundFont: String = "default.sf2") {
        assertTrue("player not ready", loop.runUntil { player.isReady })
        player.loadSoundFont(soundFont(soundFont), false)
        player.loadMidiFile(midi(tex))
        assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
    }

    override fun close() {
        player.destroy()
        loop.runFor(50)
    }

    companion object {
        fun soundFont(file: String = "default.sf2"): Uint8Array =
            TestPlatformPartials.loadFileSync("test-data/audio/$file")

        fun midi(tex: String): MidiFile {
            val score = ScoreLoader.loadAlphaTex(tex)
            val midi = MidiFile()
            MidiFileGenerator(score, Settings(), AlphaSynthMidiFileHandler(midi)).generate()
            return midi
        }
    }
}

/** A backing-track output whose media time the test sets, recording the calls of the player. */
internal class NativeSynthTestBackingTrackOutput(override var backingTrackDuration: Double) : IBackingTrackSynthOutput {
    val seekTimes = ArrayList<Double>()
    var playCalls = 0
    var pauseCalls = 0
    var openedWithBufferTime = -1.0
    val mediaEnded = EventEmitter()

    override val sampleRate: Double = 44100.0
    override var playbackRate: Double = 1.0
    override var masterVolume: Double = 1.0
    override val timeUpdate: IEventEmitterOfT<Double> = EventEmitterOfT()
    override val ready: IEventEmitter = EventEmitter()
    override val samplesPlayed: IEventEmitterOfT<Double> = EventEmitterOfT()
    override val sampleRequest: IEventEmitter = EventEmitter()

    fun simulateTime(timeMs: Double) {
        (timeUpdate as EventEmitterOfT<Double>).trigger(timeMs)
    }

    override fun seekTo(time: Double) {
        seekTimes.add(time)
    }

    override fun loadBackingTrack(backingTrack: BackingTrack) {
    }

    override fun open(bufferTimeInMilliseconds: Double) {
        openedWithBufferTime = bufferTimeInMilliseconds
        (ready as EventEmitter).trigger()
    }

    override fun play() {
        playCalls++
    }

    override fun pause() {
        pauseCalls++
    }

    override fun destroy() {
    }

    override fun addSamples(samples: Float32Array) {
    }

    override fun resetSamples() {
    }

    override fun activate() {
    }

    override suspend fun enumerateOutputDevices(): alphaTab.collections.List<ISynthOutputDevice> =
        alphaTab.collections.List()

    override suspend fun setOutputDevice(device: ISynthOutputDevice?) {
    }

    override suspend fun getOutputDevice(): ISynthOutputDevice? = null
}

/** An external media whose calls the test records. */
internal class NativeSynthTestMediaHandler(override var backingTrackDuration: Double) : IExternalMediaHandler {
    val seekTimes = ArrayList<Double>()
    var playCalls = 0
    var pauseCalls = 0

    override var playbackRate: Double = 1.0
    override var masterVolume: Double = 1.0

    override fun seekTo(time: Double) {
        seekTimes.add(time)
    }

    override fun play() {
        playCalls++
    }

    override fun pause() {
        pauseCalls++
    }
}

class NativeSynthPlayerTests {
    companion object {
        /** Four bars of quarter notes at 120 bpm: 8 s. */
        private const val FOUR_BARS =
            "\\tempo 120 . 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4 | 3.3.4 5.3.4 7.3.4 5.3.4"

        /** One bar of quarter notes at 240 bpm: 1 s. */
        private const val ONE_SHORT_BAR = "\\tempo 240 . 3.3.4 5.3.4 7.3.4 5.3.4"
    }

    @Test
    fun loadsAndBecomesReady() {
        NativeSynthTestRig().use { rig ->
            rig.load(FOUR_BARS)
            assertEquals(1, rig.readyForPlayback)
            assertTrue(rig.soundFontsLoaded >= 1)
            assertNotNull(rig.player.loadedMidiInfo)
            assertEquals(8000.0, rig.player.loadedMidiInfo!!.endTime, 1.0)
            assertEquals(PlayerState.Paused, rig.player.state)
        }
    }

    @Test
    fun playAdvancesPositionAndProducesAudio() {
        NativeSynthTestRig().use { rig ->
            rig.load(FOUR_BARS)
            assertTrue(rig.player.play())
            rig.loop.runFor(1000)
            assertEquals(PlayerState.Playing, rig.player.state)
            assertTrue(rig.states.any { it.state == PlayerState.Playing })
            val time = rig.player.timePosition
            assertTrue("time position $time", time > 500 && time < 1500)
            assertTrue("position events ${rig.positions.size}", rig.positions.size > 5)
            assertTrue("peak ${rig.device!!.peak}", rig.device!!.peak > 0.01f)
        }
    }

    @Test
    fun sf3DecodesAndPlays() {
        NativeSynthTestRig().use { rig ->
            val failures = ArrayList<Throwable>()
            rig.player.soundFontLoadFailed.on { failures.add(it) }
            rig.load(FOUR_BARS, "default.sf3")
            assertTrue(rig.player.play())
            rig.loop.runFor(1000)
            assertEquals(0, failures.size)
            assertTrue("peak ${rig.device!!.peak}", rig.device!!.peak > 0.01f)
        }
    }

    @Test
    fun pauseHoldsPosition() {
        NativeSynthTestRig().use { rig ->
            rig.load(FOUR_BARS)
            rig.player.play()
            rig.loop.runFor(500)
            rig.player.pause()
            rig.loop.runUntil { rig.player.state == PlayerState.Paused }
            rig.loop.runFor(100)
            val paused = rig.player.timePosition
            rig.loop.runFor(500)
            assertEquals(PlayerState.Paused, rig.player.state)
            assertEquals(paused, rig.player.timePosition, 1.0)
            assertTrue("paused at $paused", paused > 200)
        }
    }

    @Test
    fun seekMovesTickAndTime() {
        NativeSynthTestRig().use { rig ->
            rig.load(FOUR_BARS)
            rig.player.tickPosition = 3840.0
            assertTrue(rig.loop.runUntil { rig.positions.any { it.isSeek && it.currentTick == 3840.0 } })
            assertEquals(3840.0, rig.player.tickPosition, 0.5)
            assertEquals(2000.0, rig.player.timePosition, 1.0)

            rig.player.timePosition = 4000.0
            assertTrue(rig.loop.runUntil { rig.positions.any { it.isSeek && it.currentTick == 7680.0 } })
            assertEquals(4000.0, rig.player.timePosition, 1.0)
        }
    }

    @Test
    fun stopReturnsToStart() {
        NativeSynthTestRig().use { rig ->
            rig.load(FOUR_BARS)
            rig.player.play()
            rig.loop.runFor(500)
            rig.player.stop()
            assertTrue(rig.loop.runUntil { rig.states.any { it.state == PlayerState.Paused && it.stopped } })
            rig.loop.runUntil { rig.player.tickPosition == 0.0 }
            assertEquals(0.0, rig.player.tickPosition, 0.0)
            assertEquals(PlayerState.Paused, rig.player.state)
        }
    }

    @Test
    fun finishesAtSongEnd() {
        NativeSynthTestRig().use { rig ->
            rig.load(ONE_SHORT_BAR)
            rig.player.play()
            assertTrue("no finished event", rig.loop.runUntil(5000) { rig.finished > 0 })
            assertEquals(1, rig.finished)
            rig.loop.runUntil { rig.player.state == PlayerState.Paused }
            assertEquals(PlayerState.Paused, rig.player.state)
        }
    }

    @Test
    fun deviceLatencyKeepsPauseAndFinish() {
        // 200 ms of device buffer: positions lag the pulled audio, pause and song end still complete
        NativeSynthTestRig(8820).use { rig ->
            rig.load(ONE_SHORT_BAR)
            rig.player.play()
            rig.loop.runFor(500)
            rig.player.pause()
            assertTrue(rig.loop.runUntil { rig.player.state == PlayerState.Paused })
            rig.loop.runFor(100)
            val paused = rig.player.timePosition
            rig.loop.runFor(300)
            assertEquals(paused, rig.player.timePosition, 1.0)
            assertTrue("paused at $paused", paused > 100)

            rig.player.play()
            assertTrue("no finished event", rig.loop.runUntil(5000) { rig.finished > 0 })
            assertEquals(1, rig.finished)
            assertTrue(rig.positions.all { it.currentTime >= 0 })
        }
    }

    @Test
    fun destroyReleasesDevice() {
        val rig = NativeSynthTestRig()
        rig.load(ONE_SHORT_BAR)
        val device = rig.device!!
        rig.close()
        assertTrue(device.closed)
        assertTrue(!rig.player.isReady)
    }

    @Test
    fun outputDevicesComeFromTheDevice() {
        NativeSynthTestRig().use { rig ->
            rig.load(ONE_SHORT_BAR)
            val devices = rig.loop.await { rig.player.output.enumerateOutputDevices() }
            assertEquals(2.0, devices.length, 0.0)
            assertEquals("headless", devices[0].deviceId)
            assertTrue(devices[0].isDefault)
            assertEquals("Second", devices[1].label)
            assertTrue(!devices[1].isDefault)

            rig.loop.await { rig.player.output.setOutputDevice(devices[1]) }
            assertEquals("second", rig.device!!.selected!!.deviceId)
            val selected = rig.loop.await { rig.player.output.getOutputDevice() }
            assertEquals("second", selected!!.deviceId)
            assertEquals("Second", selected.label)

            rig.loop.await { rig.player.output.setOutputDevice(null) }
            assertNull(rig.device!!.selected)
            assertNull(rig.loop.await { rig.player.output.getOutputDevice() })
        }
    }

    @Test
    fun externalMediaPlayerFollowsTheHandler() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val media = ExternalMediaSynthOutput()
        val player = SynthPlayerFactory.createExternalPlayer(outputs, media, Settings())
        val handler = NativeSynthTestMediaHandler(8000.0)
        try {
            assertSame(media, player.output)
            assertTrue("player not ready", loop.runUntil { player.isReady })
            player.loadMidiFile(NativeSynthTestRig.midi(FOUR_BARS))
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })

            // seek: the player moves the media of the handler
            media.handler = handler
            player.timePosition = 1000.0
            assertTrue("media not seeked", loop.runUntil { handler.seekTimes.isNotEmpty() })
            assertEquals(1000.0, handler.seekTimes.last(), 1.0)

            assertTrue(player.play())
            assertEquals(1, handler.playCalls)
            assertTrue(loop.runUntil { player.state == PlayerState.Playing })
            media.updatePosition(2500.0)
            assertTrue(
                "time position ${player.timePosition}",
                loop.runUntil { abs(player.timePosition - 2500) < 1 }
            )
            assertEquals(2500 * 1.92, player.tickPosition, 1.0)

            player.pause()
            assertTrue(loop.runUntil { player.state == PlayerState.Paused })
            assertTrue(handler.pauseCalls >= 1)
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun exportsChunksOnThePlayersThread() {
        NativeSynthTestRig().use { rig ->
            rig.load(ONE_SHORT_BAR)
            val exporter = SynthPlayerFactory.createAudioExporter(rig.outputs, rig.player)
            assertExport(rig.loop, exporter, AudioExportOptions())
            exporter.destroy()
        }
    }

    @Test
    fun exportsChunksOnAnOwnThread() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val exporter = SynthPlayerFactory.createAudioExporter(outputs, null)
        val options = AudioExportOptions()
        options.soundFonts = alphaTab.collections.List(NativeSynthTestRig.soundFont())
        assertExport(loop, exporter, options)
        exporter.destroy()
    }

    @Test
    fun backingTrackPlayerFollowsTheMedia() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        // the media (5 s) is shorter than the song (8 s)
        val media = NativeSynthTestBackingTrackOutput(5000.0)
        val settings = Settings()
        val player = SynthPlayerFactory.createExternalPlayer(outputs, media, settings, media.mediaEnded)
        val states = ArrayList<PlayerStateChangedEventArgs>()
        val positions = ArrayList<PositionChangedEventArgs>()
        var finished = 0
        var soundFontsLoaded = 0
        player.stateChanged.on { states.add(it) }
        player.positionChanged.on { positions.add(it) }
        player.finished.on { finished++ }
        player.soundFontLoaded.on { soundFontsLoaded++ }
        try {
            // load: no sound font is needed to play along a backing track
            assertEquals(settings.player.bufferTimeInMilliseconds, media.openedWithBufferTime, 0.0)
            assertSame(media, player.output)
            assertTrue("player not ready", loop.runUntil { player.isReady })
            player.loadMidiFile(NativeSynthTestRig.midi(FOUR_BARS))
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
            assertEquals(1, soundFontsLoaded)
            assertEquals(8000.0, player.loadedMidiInfo!!.endTime, 1.0)

            // play: the position follows the media time (4 bars at 120 bpm: 1920 ticks per second)
            assertTrue(player.play())
            assertEquals(1, media.playCalls)
            assertTrue(loop.runUntil { player.state == PlayerState.Playing })
            for (time in doubleArrayOf(1000.0, 2500.0)) {
                media.simulateTime(time)
                assertTrue(
                    "time position ${player.timePosition}, media $time",
                    loop.runUntil { abs(player.timePosition - time) < 1 }
                )
                assertEquals(time * 1.92, player.tickPosition, 1.0)
            }
            assertTrue(positions.any { abs(it.currentTime - 2500) < 1 })

            // seek: the player moves the media
            player.timePosition = 4000.0
            assertTrue("media not seeked", loop.runUntil { media.seekTimes.isNotEmpty() })
            assertEquals(4000.0, media.seekTimes.last(), 1.0)
            media.simulateTime(4000.0)
            assertTrue(loop.runUntil { abs(player.tickPosition - 7680) < 1 })

            // pause: the media pauses and the position holds
            player.pause()
            assertTrue(loop.runUntil { player.state == PlayerState.Paused })
            assertTrue(media.pauseCalls >= 1)
            loop.runFor(100)
            assertEquals(4000.0, player.timePosition, 1.0)

            // media end before the song end: stop at the start, without a finished event
            assertTrue(player.play())
            assertTrue(loop.runUntil { player.state == PlayerState.Playing })
            media.simulateTime(5000.0)
            val pausesBeforeEnd = media.pauseCalls
            media.mediaEnded.trigger()
            assertTrue(
                "media end did not stop",
                loop.runUntil { states.any { it.state == PlayerState.Paused && it.stopped } }
            )
            assertTrue(loop.runUntil { player.tickPosition == 0.0 })
            assertEquals(PlayerState.Paused, player.state)
            assertTrue(media.pauseCalls > pausesBeforeEnd)
            assertTrue("media seeked to ${media.seekTimes.last()}", loop.runUntil { media.seekTimes.last() == 0.0 })
            loop.runFor(100)
            assertEquals(0, finished)
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun backingTrackPlayerFinishesWithTheSong() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val media = NativeSynthTestBackingTrackOutput(1500.0)
        val player = SynthPlayerFactory.createExternalPlayer(outputs, media, Settings(), media.mediaEnded)
        var finished = 0
        player.finished.on { finished++ }
        try {
            assertTrue("player not ready", loop.runUntil { player.isReady })
            player.loadMidiFile(NativeSynthTestRig.midi(ONE_SHORT_BAR))
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
            assertTrue(player.play())
            media.simulateTime(500.0)
            media.simulateTime(1100.0)
            assertTrue("no finished event", loop.runUntil(5000) { finished > 0 })
            assertEquals(1, finished)
            assertTrue(loop.runUntil { player.state == PlayerState.Paused })
            assertTrue(media.pauseCalls >= 1)
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun playerClockTicksOnThePostingThreadUntilStopped() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val clock = outputs.createClock()
        val uiThread = Thread.currentThread()
        val threads = ArrayList<Thread>()

        val before = clock.now()
        clock.startTicking(20.0) { threads.add(Thread.currentThread()) }
        assertTrue("no ticks", loop.runUntil { threads.size >= 3 })
        assertTrue("a tick ran off the UI thread", threads.all { it === uiThread })
        assertTrue("clock advanced ${clock.now() - before} ms", clock.now() - before >= 40)

        // ticks posted but not yet run when the clock stops are dropped
        Thread.sleep(100)
        clock.stopTicking()
        val count = threads.size
        loop.runFor(150)
        assertEquals(count, threads.size)

        // a restart ticks with the new callback only
        var restarted = 0
        clock.startTicking(20.0) { restarted++ }
        assertTrue("no ticks after the restart", loop.runUntil { restarted >= 2 })
        clock.stopTicking()
        assertEquals(count, threads.size)
    }

    @Test
    fun synthesisThreadClockAgreesWithThePlayerClock() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val uiClock = outputs.createClock()
        val output = outputs.createAudioOutput(Settings()) as JavaSynthPlayerOutput
        try {
            val threadClock = output.output.worker.handler.clock
            assertNotNull("the synthesis thread gives its handler no clock", threadClock)
            for (i in 0 until 20) {
                val before = uiClock.now()
                var onThread = Double.NaN
                val reader = Thread { onThread = threadClock!!.now() }
                reader.start()
                reader.join()
                val after = uiClock.now()
                assertTrue(
                    "thread clock $onThread outside the UI clock's $before..$after",
                    onThread >= before - 1 && onThread <= after + 1
                )
            }

            // both read System.nanoTime in milliseconds
            assertEquals(System.nanoTime() / 1e6, threadClock!!.now(), 1.0)
        } finally {
            output.destroy()
        }
    }

    @Test
    fun mediaPlayersWithSynthesizerGetTheDefaultSoundFontOnceHeld() {
        assertEquals(1, defaultSoundFontLoads(PlayerMode.EnabledBackingTrackWithSynthesizer))
        assertEquals(1, defaultSoundFontLoads(PlayerMode.EnabledExternalMediaWithSynthesizer))
        assertEquals(0, defaultSoundFontLoads(PlayerMode.EnabledBackingTrack))
        assertEquals(0, defaultSoundFontLoads(PlayerMode.EnabledExternalMedia))
    }

    /** The sound fonts loaded into a media player created as the Android facade creates it. */
    private fun defaultSoundFontLoads(mode: PlayerMode): Int {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val settings = Settings()
        settings.player.playerMode = mode
        var reads = 0
        val player = MediaPlayerSoundFont.loadWhenReady(
            SynthPlayerFactory.createExternalPlayer(outputs, ExternalMediaSynthOutput(), settings),
            settings,
            loop::post
        ) {
            reads++
            NativeSynthTestRig.soundFont()
        }
        var loaded = 0
        player.soundFontLoaded.on { loaded++ }
        try {
            assertTrue("a media player is ready when created", player.isReady)
            assertEquals("the sound font loads before the caller holds the player", 0, reads)
            if (mode == PlayerMode.EnabledBackingTrackWithSynthesizer ||
                mode == PlayerMode.EnabledExternalMediaWithSynthesizer
            ) {
                assertTrue("no sound font loaded", loop.runUntil { loaded > 0 })
            }
            loop.runFor(100)
            assertEquals(reads, loaded)
            return loaded
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun enablingTheSynthesizerOfAMediaPlayerLoadsTheDefaultSoundFontOnce() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val settings = Settings()
        settings.player.playerMode = PlayerMode.EnabledExternalMedia
        var reads = 0
        val player = MediaPlayerSoundFont.loadWhenReady(
            SynthPlayerFactory.createExternalPlayer(outputs, ExternalMediaSynthOutput(), settings),
            settings,
            loop::post
        ) {
            reads++
            NativeSynthTestRig.soundFont()
        } as SynthPlayerAdapter
        var loaded = 0
        player.soundFontLoaded.on { loaded++ }
        try {
            loop.runFor(100)
            assertEquals("a disabled synthesizer needs no sound font", 0, reads)
            player.isSynthesizerEnabled = true
            assertTrue("no sound font loaded", loop.runUntil { loaded > 0 })
            player.isSynthesizerEnabled = false
            player.isSynthesizerEnabled = true
            loop.runFor(100)
            assertEquals(1, reads)
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun backingTrackPlayerMovesBetweenMediaUpdatesUntilDestroyed() {
        val loop = NativeSynthTestLoop()
        val outputs = JavaSynthPlayerOutputFactory(loop::post) { _, _ -> null }
        val media = NativeSynthTestBackingTrackOutput(8000.0)
        val player = SynthPlayerFactory.createExternalPlayer(outputs, media, Settings())
        val positions = ArrayList<Double>()
        player.positionChanged.on { positions.add(it.currentTime) }
        assertTrue("player not ready", loop.runUntil { player.isReady })
        player.loadMidiFile(NativeSynthTestRig.midi(FOUR_BARS))
        assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
        assertTrue(player.play())
        media.simulateTime(10.0)

        // without further media updates the position follows the media on the clock's ticks
        val afterUpdate = positions.size
        assertTrue("no positions between updates", loop.runUntil { positions.size >= afterUpdate + 2 })
        assertTrue("position ${positions.last()}", positions.last() > 10)

        player.destroy()
        val count = positions.size
        loop.runFor(200)
        assertEquals(count, positions.size)
    }

    @Test
    fun createWithAudioDeviceOpensTheDevice() {
        val loop = NativeSynthTestLoop()
        var device: NativeSynthHeadlessDevice? = null
        val settings = Settings()
        settings.player.playerMode = PlayerMode.EnabledSynthesizer
        val player = AlphaSynth.createWithAudioDevice(settings, loop::post) { sink, sampleRate ->
            val d = NativeSynthHeadlessDevice(sink, sampleRate)
            device = d
            d
        }
        try {
            assertNotNull("device not opened", device)
            assertTrue("player not ready", loop.runUntil { player.isReady })
            player.loadSoundFont(NativeSynthTestRig.soundFont(), false)
            player.loadMidiFile(NativeSynthTestRig.midi(ONE_SHORT_BAR))
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
            assertTrue(player.play())
            assertTrue("the device does not play the song", loop.runUntil { device!!.peak > 0.01f })

            val devices = loop.await { player.enumerateOutputDevices() }
            assertEquals(2.0, devices.length, 0.0)
            loop.await { player.setOutputDevice(devices[1]) }
            assertEquals("second", device!!.selected!!.deviceId)
            assertEquals("second", loop.await { player.getOutputDevice() }!!.deviceId)
        } finally {
            player.destroy()
            loop.runFor(50)
        }
        assertTrue(device!!.closed)
    }

    @Test
    fun createWithPlatformOutputRendersSilentlyAndExports() {
        // without a UI thread the events are raised on the synthesis threads; the loop only waits
        val loop = NativeSynthTestLoop()
        val settings = Settings()
        settings.player.playerMode = PlayerMode.EnabledAutomatic
        val player = AlphaSynth.createWithPlatformOutput(settings)
        try {
            assertTrue("player not ready", loop.runUntil { player.isReady })
            assertEquals(0.0, loop.await { player.enumerateOutputDevices() }.length, 0.0)
            player.loadSoundFont(NativeSynthTestRig.soundFont(), false)
            player.loadMidiFile(NativeSynthTestRig.midi(ONE_SHORT_BAR))
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })

            // the export uses the loaded sound font
            val exporter = player.createAudioExporter()
            assertExport(loop, exporter, AudioExportOptions())
            exporter.destroy()
        } finally {
            player.destroy()
            loop.runFor(50)
        }
    }

    @Test
    fun handlerWithoutUiThreadLoadsThenThrows() {
        val loop = NativeSynthTestLoop()
        val settings = Settings()
        settings.player.playerMode = PlayerMode.EnabledAutomatic
        val player = AlphaSynth.createWithPlatformOutput(settings)
        try {
            try {
                player.ready.on {
                    player.loadSoundFont(NativeSynthTestRig.soundFont(), false)
                    player.loadMidiFile(NativeSynthTestRig.midi(ONE_SHORT_BAR))
                    throw IllegalStateException("handler failed")
                }
            } catch (_: IllegalStateException) {
                // the player was ready already, so the handler ran here
            }
            assertTrue("not ready for playback", loop.runUntil { player.isReadyForPlayback })
        } finally {
            player.destroy()
        }
    }

    @Test
    fun createWithPlatformOutputRejectsModesWithoutOutput() {
        val settings = Settings()
        settings.player.playerMode = PlayerMode.EnabledBackingTrack
        org.junit.Assert.assertThrows(AlphaTabError::class.java) { AlphaSynth.createWithPlatformOutput(settings) }
        settings.player.playerMode = PlayerMode.Disabled
        org.junit.Assert.assertThrows(AlphaTabError::class.java) { AlphaSynth.createWithPlatformOutput(settings) }
    }

    private fun assertExport(loop: NativeSynthTestLoop, exporter: IAudioExporterWorker, options: AudioExportOptions) {
        options.sampleRate = 44100.0
        loop.await {
            exporter.initialize(
                options,
                NativeSynthTestRig.midi(ONE_SHORT_BAR),
                alphaTab.collections.List<BackingTrackSyncPoint>(),
                DoubleDoubleMap()
            )
        }
        val chunk: AudioExportChunk? = loop.await { exporter.render(500.0) }
        assertNotNull(chunk)
        // chunks are rendered in whole synthesis blocks of 128 frames
        assertEquals(22050.0, chunk!!.samples.length / 2, 128.0)
        assertEquals(0.0, chunk.currentTime, 0.0)
        assertEquals(1000.0, chunk.endTime, 1.0)
        // alphaTab's currentTick is the tick after the chunk: 500 ms at 240 bpm = 1920 ticks
        assertEquals(1920.0, chunk.currentTick, 12.0)
        var peak = 0.0
        for (i in 0 until chunk.samples.length.toInt()) {
            peak = max(peak, abs(chunk.samples[i]))
        }
        assertTrue("peak $peak", peak > 0.01)
        var chunks = 0
        while (true) {
            val next = loop.await { exporter.render(500.0) } ?: break
            if (chunks == 0) {
                assertEquals(500.0, next.currentTime, 3.0)
            }
            chunks++
            assertTrue("export does not end", chunks < 20)
        }
        assertTrue("song end reached early", chunks >= 1)
    }
}
