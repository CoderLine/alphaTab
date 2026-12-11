package alphaTab.compose

import android.net.Uri
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.SaverScope
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class SaveableStateTest {
    private val scope = object : SaverScope {
        override fun canBeSaved(value: Any): Boolean = true
    }

    private fun <T> roundTrip(saver: Saver<T, Any>, value: T): T? {
        val saved = with(saver) { scope.save(value) } ?: return null
        return saver.restore(saved)
    }

    @Test
    fun viewStateRoundTrips() {
        val state = AlphaTabViewState(
            scrollX = 12,
            scrollY = 345,
            tickPosition = 1920.0,
            rangeStartTick = 960.0,
            rangeEndTick = 3840.0,
            isLooping = true,
            playbackSpeed = 0.75
        )
        assertEquals(state, roundTrip(AlphaTabViewState.Saver, state))
        assertEquals(AlphaTabViewState(), roundTrip(AlphaTabViewState.Saver, AlphaTabViewState()))
    }

    @Test
    fun uriAssetAndTexSourcesRoundTrip() {
        val uri = AlphaTabSource.Uri(Uri.parse("content://media/documents/song%201.gp"))
        assertEquals(uri, roundTrip(AlphaTabSource.Saver, uri))
        assertEquals(AlphaTabSource.Asset("a/b.gp"), roundTrip(AlphaTabSource.Saver, AlphaTabSource.Asset("a/b.gp")))
        assertEquals(AlphaTabSource.Tex("C4.4"), roundTrip(AlphaTabSource.Saver, AlphaTabSource.Tex("C4.4")))
    }

    @Test
    fun bytesAndMissingSourcesAreNotSaved() {
        assertNull(with(AlphaTabSource.Saver) { scope.save(AlphaTabSource.Bytes(byteArrayOf(1))) })
        assertNull(with(AlphaTabSource.Saver) { scope.save(null) })
    }

    @Test
    fun assetUriPointsIntoTheAssets() {
        val uri = assetUri("scores/my song#1.gp")
        assertEquals("file", uri.scheme)
        assertEquals("/android_asset/scores/my song#1.gp", uri.path)
    }
}
