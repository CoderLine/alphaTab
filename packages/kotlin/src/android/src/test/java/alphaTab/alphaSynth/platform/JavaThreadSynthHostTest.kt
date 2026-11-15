package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.player.AlphaSynthWorkerMessageSetMasterVolume
import alphaTab.alphaSynth.player.MidiParser
import alphaTab.alphaSynth.player.PlayerState
import alphaTab.alphaSynth.player.SynthPlayer
import alphaTab.alphaSynth.player.TimelineClockSource
import alphaTab.alphaSynth.player.TimelinePlayerOutput
import alphaTab.alphaSynth.testHelpers.TestData
import alphaTab.core.ecmaScript.ArrayBuffer
import alphaTab.platform.android.JavaSynthPlayerOutput
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import kotlin.math.abs
import kotlin.math.max

@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
class JavaThreadSynthHostTest {
    private companion object {
        const val SAMPLE_RATE = 44100.0
    }

    /**
     * A player whose timeline host runs on the main loop and follows a renderer on a Java worker
     * thread, pulled by a headless real-time output.
     */
    private class Host : AutoCloseable {
        val main = MainThreadLoop()
        val output = JavaThreadSynthOutput(SAMPLE_RATE, 200.0) { action -> main.post(action) }
        val device = HeadlessAudioOutput(output.sink, SAMPLE_RATE, 441)
        val player = SynthPlayer()
        val probe = PlayerProbe(player)
        private val renderer = JavaSynthPlayerOutput(output, null)
        val timeline = TimelinePlayerOutput(TimelineClockSource.Renderer, SAMPLE_RATE, null, { renderer }, true)

        @Volatile
        var peak = 0f

        @Volatile
        var workerError: Throwable? = null

        init {
            output.worker.onError = { e -> if (workerError == null) workerError = e }
            device.quantumRendered = { buffer, frames ->
                var p = 0f
                for (i in 0 until frames * 2) {
                    p = max(p, abs(buffer[i]))
                }
                if (p > peak) {
                    peak = p
                }
            }
            player.connect(timeline)
            device.start()
        }

        fun loadSong() {
            player.loadSoundFont(TestData.loadArrayBuffer("test-data/core/sonivox.sf2"))
            assertTrue("bank loaded", main.runUntil(20000) { probe.bankLoaded })
            val midi = MidiParser.parse(TestData.loadArrayBuffer("test-data/core/C3.mid"))
            player.loadMidi(midi.events, midi.tempoMap, midi.timeSigMap, midi.ticksPerBeat, midi.durationTicks)
            assertTrue("midi loaded", main.runUntil(5000) { probe.midiLoaded })
            assertTrue("ready", probe.ready)
        }

        override fun close() {
            device.close()
            output.close()
        }
    }

    @Test(timeout = 60000)
    fun playsAMidiFileInRealTimeWithTransportCommands() {
        Host().use { host ->
            val probe = host.probe
            val main = host.main
            host.loadSong()

            // play: C3.mid is four quarter notes at 120 BPM (2 s, 3840 ticks).
            assertTrue(host.player.play())
            assertTrue("playing", main.runUntil(2000) { probe.state == PlayerState.Playing })
            val first = probe.positionCount
            assertTrue("position advances", main.runUntil(5000) { probe.lastTimeMs >= 1300 })
            val startIndex = first + 1
            val endIndex = probe.positionCount - 1
            val songMs = probe.positionTimeMs[endIndex] - probe.positionTimeMs[startIndex]
            val wallMs = probe.positionWallMs[endIndex] - probe.positionWallMs[startIndex]
            val rate = songMs / wallMs
            println("[FX12] Kotlin real-time rate ${"%.4f".format(rate)} over ${"%.0f".format(wallMs)} ms wall, ${endIndex - startIndex} reports")
            assertTrue("position rate $rate", abs(rate - 1) <= 0.05)
            assertTrue("audible output", host.peak > 0.01f)

            // pause: playback stops, the position stays put.
            host.player.pause()
            assertTrue("paused", main.runUntil(2000) { probe.state == PlayerState.Paused })
            main.runFor(100)
            val pausedAt = probe.lastTimeMs
            main.runFor(300)
            assertEquals("no position change while paused", pausedAt, probe.lastTimeMs, 1e-9)
            assertTrue("paused at $pausedAt", pausedAt >= 1300 && pausedAt < 1600)

            // seek while paused: reported at once, stays paused.
            host.player.seek(1920.0)
            assertTrue("seek reported", main.runUntil(2000) { abs(probe.lastTick - 1920) < 1 })
            assertEquals(PlayerState.Paused, probe.state)

            // play to the end: finished once, stopped at the start.
            assertTrue(host.player.play())
            assertTrue("finished", main.runUntil(5000) { probe.finished == 1 })
            assertTrue("stopped after finish", main.runUntil(2000) { probe.state == PlayerState.Paused && probe.stopped })
            main.runFor(100)
            assertEquals("back at the start", 0.0, probe.lastTick, 1e-9)

            // stop during playback.
            assertTrue(host.player.play())
            assertTrue(main.runUntil(3000) { probe.state == PlayerState.Playing && probe.lastTimeMs > 300 })
            host.player.stop()
            assertTrue("stopped", main.runUntil(2000) { probe.state == PlayerState.Paused && probe.stopped })
            main.runFor(150)
            assertEquals(0.0, probe.lastTick, 1e-9)
            assertEquals(1, probe.finished)

            assertEquals(host.workerError?.toString(), 0L, host.output.worker.errorCount)
            assertEquals(0L, host.output.sink.droppedReports)
        }
    }

    @Test(timeout = 60000)
    fun commandsFromOtherThreadsWhilePlayingAreSafe() {
        Host().use { host ->
            val probe = host.probe
            val main = host.main
            host.loadSong()
            host.player.isLooping = true
            assertTrue(host.player.play())
            assertTrue(main.runUntil(2000) { probe.state == PlayerState.Playing })

            val posters = Array(2) {
                Thread {
                    for (i in 0 until 500) {
                        val msg = AlphaSynthWorkerMessageSetMasterVolume()
                        msg.volume = (i % 10) / 10.0
                        host.output.sendMessage(msg, alphaTab.collections.List<ArrayBuffer>())
                    }
                }
            }
            posters.forEach { it.start() }

            val random = Random(5)
            for (i in 0 until 1000) {
                when (i % 5) {
                    0 -> host.player.setVolume((i % 16).toDouble(), random.nextDouble())
                    1 -> host.player.seek(random.nextInt(3840).toDouble())
                    2 -> host.player.setMasterVolume(random.nextDouble())
                    3 -> if (i % 100 == 3) {
                        host.player.pause()
                        main.runFor(5)
                        host.player.play()
                    }
                    else -> main.runFor(0)
                }
            }
            posters.forEach { it.join() }

            val worker = host.output.worker
            assertTrue("all messages handled", main.runUntil(10000) { worker.messagesHandled == worker.messagesPosted })
            assertEquals(host.workerError?.toString(), 0L, worker.errorCount)

            // Still a working player: it settles on playing and the position advances.
            host.player.setMasterVolume(1.0)
            host.player.seek(0.0)
            main.runFor(300)
            if (probe.state != PlayerState.Playing) {
                host.player.play()
            }
            assertTrue("playing", main.runUntil(2000) { probe.state == PlayerState.Playing })
            val before = probe.lastTimeMs
            main.runFor(400)
            assertTrue("position advances: $before -> ${probe.lastTimeMs}", probe.lastTimeMs - before > 200)
            host.player.stop()
            assertTrue(main.runUntil(2000) { probe.stopped })
            assertEquals(host.workerError?.toString(), 0L, worker.errorCount)
        }
    }
}
