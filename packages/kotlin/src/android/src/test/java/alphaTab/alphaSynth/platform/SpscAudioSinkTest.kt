package alphaTab.alphaSynth.platform

import alphaTab.alphaSynth.platform.android.AudioTrackLatency
import alphaTab.core.ecmaScript.Float32Array
import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.util.Random
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicBoolean
import java.util.concurrent.atomic.AtomicInteger
import java.util.concurrent.atomic.AtomicReference
import java.util.concurrent.locks.LockSupport
import kotlin.math.min

@kotlin.contracts.ExperimentalContracts
@kotlin.ExperimentalUnsignedTypes
class SpscAudioSinkTest {
    private fun takeReports(sink: SpscAudioSink): List<LongArray> {
        val reports = ArrayList<LongArray>()
        val r = LongArray(2)
        while (sink.tryTakeReport(r)) {
            reports.add(r.copyOf())
        }
        return reports
    }

    private fun readAndReport(sink: SpscAudioSink, output: FloatArray, reads: Int, frames: Int): List<Long> {
        val played = ArrayList<Long>()
        for (r in 0 until reads) {
            sink.read(output, 0, frames)
            for (report in takeReports(sink)) {
                played.add(report[1])
            }
        }
        return played
    }

    @Test
    fun oneShotMixesOnTopWithoutChangingPlayedCountsOrReports() {
        val a = SpscAudioSink(44100.0, 100.0)
        val b = SpscAudioSink(44100.0, 100.0)
        a.write(SinkTestData.constant(500, 0.5f), 500.0)
        b.write(SinkTestData.constant(500, 0.5f), 500.0)
        b.playOneShot(SinkTestData.constant(300, 0.25f), 300.0, 64.0)
        val outA = FloatArray(512 * 2)
        val outB = FloatArray(512 * 2)
        for (r in 0 until 4) {
            a.read(outA, r * 256, 128)
            b.read(outB, r * 256, 128)
        }
        for (k in 0 until 512) {
            val extra = if (k < 300) 0.25f else 0f
            assertEquals("frame $k", (outA[k * 2] + extra).toDouble(), outB[k * 2].toDouble(), 1e-6)
            assertEquals((outA[k * 2 + 1] + extra).toDouble(), outB[k * 2 + 1].toDouble(), 1e-6)
        }
        val reportsA = takeReports(a)
        val reportsB = takeReports(b)
        assertEquals(reportsA.size, reportsB.size)
        for (i in reportsA.indices) {
            assertArrayEquals(reportsA[i], reportsB[i])
        }
        assertEquals(a.framesPlayedTotal, b.framesPlayedTotal)
    }

    @Test
    fun oneShotSoundsWhileTheRingIsEmptyAndThroughAFlush() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.playOneShot(SinkTestData.constant(1000, 0.5f), 1000.0, 64.0)
        val output = FloatArray(128 * 2)
        sink.read(output, 0, 128)
        assertEquals(0.5f, output[0])
        assertEquals(0.5f, output[255])
        sink.flush(128.0)
        sink.read(output, 0, 128)
        assertEquals(0.5f, output[255])
        assertEquals(0L, sink.framesPlayedTotal)
        for (report in takeReports(sink)) {
            assertEquals(0L, report[1])
        }
    }

    @Test
    fun newOneShotFadesOutTheSoundingOne() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.playOneShot(SinkTestData.constant(1000, 1f), 1000.0, 64.0)
        val output = FloatArray(256 * 2)
        sink.read(output, 0, 128)
        sink.playOneShot(SinkTestData.constant(1000, 0.25f), 1000.0, 100.0)
        sink.read(output, 0, 256)
        for (k in listOf(0, 49, 99)) {
            assertEquals("frame $k", 0.25 + (100 - 1 - k) / 100.0, output[k * 2].toDouble(), 1e-6)
        }
        assertEquals(0.25f, output[100 * 2])
        assertEquals(0.25f, output[255 * 2])
    }

    @Test
    fun outputLatencyHoldsReportsBackUntilTheDevicePlayedTheFrames() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.outputLatencyFrames = 256
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        val output = FloatArray(256)
        // a frame is audible once the device pulled 256 further frames: 128-frame reads report
        // the count of two reads earlier
        assertEquals(listOf<Long>(), readAndReport(sink, output, 2, 128))
        assertEquals(listOf<Long>(128, 256, 384), readAndReport(sink, output, 3, 128))
        assertEquals(640L, sink.framesPlayedTotal)
    }

    @Test
    fun outputLatencyReportsCatchUpWhileTheDevicePullsSilence() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.outputLatencyFrames = 256
        val signals = AtomicInteger(0)
        sink.dataConsumed = { signals.incrementAndGet() }
        sink.write(SinkTestData.constant(300, 1f), 300.0)
        val output = FloatArray(256)
        assertEquals(listOf<Long>(128, 256), readAndReport(sink, output, 4, 128))
        // the ring is empty: the last frames are reported when the silence after them was pulled
        val before = signals.get()
        assertEquals(listOf<Long>(300), readAndReport(sink, output, 1, 128))
        assertEquals("the delayed report wakes the synthesis thread", before + 1, signals.get())
        assertEquals(listOf<Long>(), readAndReport(sink, output, 3, 128))
        assertEquals((8 * 128 - 300).toLong(), sink.underrunFrames)
    }

    @Test
    fun outputLatencyDoesNotDelayTheReportsOfAFlush() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.outputLatencyFrames = 256
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        val output = FloatArray(256)
        assertEquals(listOf<Long>(128, 256), readAndReport(sink, output, 4, 128))

        // pause: the faded epoch reports every frame handed to the device, at once
        sink.flush(64.0)
        sink.read(output, 0, 128)
        val reports = takeReports(sink)
        assertEquals(2, reports.size)
        assertArrayEquals(longArrayOf(0, 576), reports[0])
        assertArrayEquals(longArrayOf(1, 0), reports[1])

        // the new epoch is held back again
        sink.write(SinkTestData.constant(500, 0.5f), 500.0)
        assertEquals(listOf<Long>(128), readAndReport(sink, output, 3, 128))
    }

    @Test
    fun outputLatencyNeverMovesTheReportBackwards() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        val output = FloatArray(256)
        assertEquals(listOf<Long>(128, 256, 384, 512), readAndReport(sink, output, 4, 128))

        // a device reporting a latency only now: no report until the frames after 512 are audible
        sink.outputLatencyFrames = 384
        assertEquals(listOf<Long>(), readAndReport(sink, output, 3, 128))
        assertEquals(listOf<Long>(640, 768), readAndReport(sink, output, 2, 128))

        // a shrinking latency reports the newer counts at once
        sink.outputLatencyFrames = 0
        assertEquals(listOf<Long>(1000), readAndReport(sink, output, 1, 128))
    }

    @Test
    fun outputLatencyIsNeverNegative() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.outputLatencyFrames = -5
        assertEquals(0, sink.outputLatencyFrames)
    }

    @Test
    fun audioTrackLatencyIsThePulledFramesNotYetPresented() {
        // 10000 frames pulled; 6000 presented 50 ms before now at 48 kHz: 6000 + 2400 presented
        assertEquals(1600, AudioTrackLatency.pendingFrames(10000, 6000, 1_000_000_000L, 1_050_000_000L, 48000))
        // a timestamp taken now
        assertEquals(4000, AudioTrackLatency.pendingFrames(10000, 6000, 2_000_000_000L, 2_000_000_000L, 48000))
        // a stale timestamp extrapolates past the pulled frames: clamped at 0
        assertEquals(0, AudioTrackLatency.pendingFrames(10000, 6000, 0L, 1_000_000_000L, 48000))
    }

    @Test
    fun capacityIsRoundedUpToRenderBlocks() {
        val sink = SpscAudioSink(44100.0, 100.0)
        assertEquals(4480, sink.capacityFrames)
        assertEquals(4480.0, sink.writableFrames, 0.0)
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        assertEquals(3480.0, sink.writableFrames, 0.0)
    }

    @Test
    fun flushFadesTheHeardAudioThenPlaysTheNewEpoch() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        val output = FloatArray(400)
        sink.read(output, 0, 100)
        assertEquals(1f, output[198], 0f)

        assertEquals(1.0, sink.flush(64.0), 0.0)
        sink.write(SinkTestData.constant(500, 0.5f), 500.0)
        sink.read(output, 0, 200)
        for (k in 0 until 64) {
            assertEquals("fade frame $k", (63 - k) / 64.0, output[k * 2].toDouble(), 1e-6)
            assertEquals("fade frame $k", (63 - k) / 64.0, output[k * 2 + 1].toDouble(), 1e-6)
        }
        for (k in 64 until 200) {
            assertEquals("new epoch frame $k", 0.5f, output[k * 2], 0f)
        }

        val reports = takeReports(sink)
        assertEquals(4, reports.size)
        assertArrayEquals(longArrayOf(0, 100), reports[0])
        assertArrayEquals(longArrayOf(0, 164), reports[1])
        assertArrayEquals(longArrayOf(1, 0), reports[2])
        assertArrayEquals(longArrayOf(1, 136), reports[3])
        // 836 old-epoch frames were dropped, 364 new-epoch frames remain queued.
        assertEquals(4480.0 - 364, sink.writableFrames, 0.0)
        assertEquals(0L, sink.underrunFrames)
    }

    @Test
    fun flushDuringFadeShortensTheFadeFromItsCurrentGain() {
        val sink = SpscAudioSink(44100.0, 100.0)
        sink.write(SinkTestData.constant(1000, 1f), 1000.0)
        val output = FloatArray(200)
        sink.read(output, 0, 10)
        sink.flush(100.0)
        sink.read(output, 0, 50)
        assertEquals(99 / 100.0, output[0].toDouble(), 1e-6)
        assertEquals(50 / 100.0, output[49 * 2].toDouble(), 1e-6)

        assertEquals(2.0, sink.flush(10.0), 0.0)
        sink.write(SinkTestData.constant(100, 0.25f), 100.0)
        sink.read(output, 0, 30)
        // gain 0.5 continues over 10 frames: total = 10 / 0.5 = 20.
        for (k in 0 until 10) {
            assertEquals("shortened fade frame $k", (9 - k) / 20.0, output[k * 2].toDouble(), 1e-6)
        }
        for (k in 10 until 30) {
            assertEquals("epoch 2 frame $k", 0.25f, output[k * 2], 0f)
        }

        val reports = takeReports(sink)
        val last = reports.size - 1
        assertArrayEquals(longArrayOf(0, 70), reports[last - 2])
        assertArrayEquals(longArrayOf(2, 0), reports[last - 1])
        assertArrayEquals(longArrayOf(2, 20), reports[last])
        assertFalse("skipped epoch 1 is never reported", reports.any { it[0] == 1L })
    }

    @Test
    fun flushWithNothingQueuedCompletesAtOnce() {
        val sink = SpscAudioSink(48000.0, 50.0)
        val output = FloatArray(40)
        output[0] = 7f
        sink.flush(144.0)
        sink.read(output, 0, 20)
        assertEquals(0f, output[0], 0f)
        val reports = takeReports(sink)
        assertEquals(2, reports.size)
        assertArrayEquals(longArrayOf(0, 0), reports[0])
        assertArrayEquals(longArrayOf(1, 0), reports[1])
        assertEquals("silence before an epoch starts is no underrun", 0L, sink.underrunFrames)
    }

    @Test
    fun underrunOutputsSilenceWithoutAdvancingThePosition() {
        val sink = SpscAudioSink(44100.0, 50.0)
        sink.write(SinkTestData.constant(100, 1f), 100.0)
        val output = FloatArray(600)
        sink.read(output, 0, 300)
        assertEquals(1f, output[99 * 2], 0f)
        assertEquals(0f, output[100 * 2], 0f)
        assertEquals(200L, sink.underrunFrames)
        val reports = takeReports(sink)
        assertArrayEquals(longArrayOf(0, 100), reports[reports.size - 1])
    }

    @Test
    fun writeBeyondWritableFramesIsDiscarded() {
        val sink = SpscAudioSink(44100.0, 1.0)
        assertEquals(128, sink.capacityFrames)
        sink.write(SinkTestData.constant(200, 1f), 200.0)
        assertEquals(72L, sink.overflowFrames)
        assertEquals(0.0, sink.writableFrames, 0.0)
    }

    @Test(timeout = 60000)
    fun producerAndConsumerThreadsTransferEveryFrameOnce() {
        val total = 2_000_000
        val sink = SpscAudioSink(44100.0, 50.0)
        val producerThread = AtomicReference<Thread>()
        sink.dataConsumed = { producerThread.get()?.let { LockSupport.unpark(it) } }
        var lastPlayed = -1L
        var reportsMonotonic = true
        val stop = AtomicBoolean(false)
        val report = LongArray(2)
        fun drainReports() {
            while (sink.tryTakeReport(report)) {
                reportsMonotonic = reportsMonotonic && report[0] == 0L && report[1] >= lastPlayed
                lastPlayed = report[1]
            }
        }

        val producer = Thread {
            val block = FloatArray(256)
            val samples = Float32Array(block)
            var next = 1
            while (next <= total && !stop.get()) {
                drainReports()
                if (sink.writableFrames < 128) {
                    LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5))
                    continue
                }
                val frames = min(128, total - next + 1)
                for (f in 0 until frames) {
                    block[f * 2] = (next + f).toFloat()
                    block[f * 2 + 1] = -(next + f).toFloat()
                }
                sink.write(samples, frames.toDouble())
                next += frames
            }
        }
        producerThread.set(producer)

        var expected = 1L
        var error: String? = null
        val consumer = Thread {
            val random = Random(4711)
            val buffer = FloatArray(2048)
            while (expected <= total && error == null) {
                val frames = random.nextInt(1023) + 1
                sink.read(buffer, 0, frames)
                for (f in 0 until frames) {
                    val l = buffer[f * 2]
                    if (l == 0f) {
                        continue
                    }
                    if (l != expected.toFloat() || buffer[f * 2 + 1] != -expected.toFloat()) {
                        error = "frame $l/${buffer[f * 2 + 1]}, expected $expected"
                        break
                    }
                    expected++
                }
                if (random.nextInt(64) == 0) {
                    Thread.sleep(1)
                }
            }
        }
        producer.start()
        consumer.start()
        consumer.join()
        stop.set(true)
        producer.join()
        assertEquals(null, error)
        assertEquals((total + 1).toLong(), expected)
        assertEquals(total.toLong(), sink.framesPlayedTotal)
        drainReports()
        assertTrue("reports are cumulative and of epoch 0", reportsMonotonic)
        assertEquals(total.toLong(), lastPlayed)
    }

    @Test(timeout = 60000)
    fun flushesUnderThreadsNeverLeakFramesOfAnEarlierEpoch() {
        val flushes = 300
        val finalFrames = 20000
        val sink = SpscAudioSink(44100.0, 20.0)
        val producerThread = AtomicReference<Thread>()
        sink.dataConsumed = { producerThread.get()?.let { LockSupport.unpark(it) } }
        val finalEpoch = AtomicInteger(-1)
        val consumerDone = AtomicBoolean(false)

        val producer = Thread {
            val block = FloatArray(256)
            val samples = Float32Array(block)
            val random = Random(17)
            var epoch = 0
            var seq = 1
            var untilFlush = random.nextInt(4000 - 64) + 64
            while (!consumerDone.get() && !(epoch == flushes && seq > finalFrames)) {
                if (epoch < flushes && untilFlush <= 0) {
                    epoch = sink.flush(0.0).toInt()
                    seq = 1
                    untilFlush = random.nextInt(4000 - 64) + 64
                    if (epoch == flushes) {
                        finalEpoch.set(epoch)
                    }
                    continue
                }
                if (sink.writableFrames < 128) {
                    LockSupport.parkNanos(TimeUnit.MILLISECONDS.toNanos(5))
                    continue
                }
                val frames = if (epoch == flushes) min(128, finalFrames - seq + 1) else 128
                for (f in 0 until frames) {
                    block[f * 2] = (seq + f).toFloat()
                    block[f * 2 + 1] = (epoch + 1).toFloat()
                }
                sink.write(samples, frames.toDouble())
                seq += frames
                untilFlush -= frames
            }
        }
        producerThread.set(producer)

        var failure: String? = null
        var epochsSeen = 0
        val consumer = Thread {
            val buffer = FloatArray(1024)
            val random = Random(23)
            var currentEpoch = -1
            var expected = 1L
            while (failure == null) {
                val frames = random.nextInt(512 - 32) + 32
                sink.read(buffer, 0, frames)
                val epoch = sink.consumerEpoch
                for (f in 0 until frames) {
                    val seq = buffer[f * 2]
                    if (seq == 0f) {
                        continue
                    }
                    val tag = buffer[f * 2 + 1].toInt() - 1
                    if (tag != epoch) {
                        failure = "frame of epoch $tag played in epoch $epoch"
                        break
                    }
                    if (tag != currentEpoch) {
                        currentEpoch = tag
                        expected = 1
                        epochsSeen++
                    }
                    if (seq != expected.toFloat()) {
                        failure = "epoch $tag: frame $seq, expected $expected"
                        break
                    }
                    expected++
                }
                if (currentEpoch == flushes && expected > finalFrames) {
                    break
                }
            }
        }
        producer.start()
        consumer.start()
        consumer.join()
        consumerDone.set(true)
        producer.join()
        assertEquals(null, failure)
        assertEquals(flushes, finalEpoch.get())
        assertTrue("epochs seen: $epochsSeen", epochsSeen > 1)
    }
}
