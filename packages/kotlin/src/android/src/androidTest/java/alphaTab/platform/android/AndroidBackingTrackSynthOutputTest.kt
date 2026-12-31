package alphaTab.platform.android

import alphaTab.AlphaTabViewTestActivity
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.importer.ScoreLoader
import alphaTab.model.BackingTrack
import android.os.SystemClock
import androidx.test.core.app.ActivityScenario
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.concurrent.CountDownLatch
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit

/** The audio file of a song in the media player of the device. */
@RunWith(AndroidJUnit4::class)
class AndroidBackingTrackSynthOutputTest {
    /** A silent WAV file with 8000 samples of 8 bit per second. */
    private fun backingTrack(seconds: Int): BackingTrack {
        val size = seconds * 8000
        val wav = ByteBuffer.allocate(44 + size).order(ByteOrder.LITTLE_ENDIAN)
        wav.put("RIFF".toByteArray()).putInt(36 + size).put("WAVEfmt ".toByteArray()).putInt(16)
        wav.putShort(1).putShort(1).putInt(8000).putInt(8000).putShort(1).putShort(8)
        wav.put("data".toByteArray()).putInt(size)
        while (wav.hasRemaining()) {
            wav.put(128.toByte())
        }
        return BackingTrack().apply { rawAudioFile = Uint8Array(wav.array()) }
    }

    @Test
    fun aSongWithAudioPlaysInTheView() {
        ActivityScenario.launch(AlphaTabViewTestActivity::class.java).use { scenario ->
            val ready = CountDownLatch(1)
            val played = CountDownLatch(1)
            scenario.onActivity { activity ->
                val api = activity.view.api
                api.playerReady.on { ready.countDown() }
                api.playerPositionChanged.on { if (it.currentTime > 500) played.countDown() }
                val score = ScoreLoader.loadAlphaTex("\\tempo 60 . C4.1 | C4.1")
                score.backingTrack = backingTrack(8)
                api.renderScore(score)
            }
            assertTrue(ready.await(30, TimeUnit.SECONDS))
            scenario.onActivity { it.view.api.play() }
            assertTrue(played.await(30, TimeUnit.SECONDS))
            scenario.onActivity { it.view.api.stop() }
        }
    }

    @Test
    fun theSpeedIsKeptAndDoesNotStartThePlayback() {
        val output = AndroidBackingTrackSynthOutput(ApplicationProvider.getApplicationContext()) { it() }
        val times = LinkedBlockingQueue<Double>()
        output.timeUpdate.on { times.add(it) }
        fun waitFor(time: Double): Double {
            while (true) {
                val t = times.poll(10, TimeUnit.SECONDS) ?: throw AssertionError("No time after $time ms")
                if (t >= time) {
                    return t
                }
            }
        }
        try {
            output.playbackRate = 0.5
            output.loadBackingTrack(backingTrack(30))
            assertEquals(0.5, output.playbackRate, 0.0)

            output.play()
            val from = waitFor(200.0)
            val start = SystemClock.elapsedRealtime()
            val to = waitFor(from + 750)
            assertEquals(0.5, (to - from) / (SystemClock.elapsedRealtime() - start), 0.1)

            output.pause()
            times.clear()
            output.playbackRate = 2.0
            SystemClock.sleep(1000)
            output.play()
            assertEquals(to, waitFor(0.0), 200.0)
        } finally {
            output.destroy()
        }
    }
}
