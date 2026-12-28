package alphaTab

import alphaTab.model.Track
import android.net.Uri
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config
import java.io.ByteArrayInputStream
import java.io.InputStream

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [35])
class AlphaTabSourcesTest {
    private fun track(index: Int): Track = Track().apply { this.index = index.toDouble() }

    @Test
    fun tracksSelectTheirIndexes() {
        val selection = TrackSelection.tracks(listOf(track(2), track(0)))
        assertEquals(listOf(2.0, 0.0), selection.trackIndexes.toList())
        assertTrue(TrackSelection.tracks(emptyList()).isSameAs(TrackSelection.first))
        assertTrue(selection.isSameAs(TrackSelection.indexes(2, 0)))
    }

    @Test
    fun uriSourcesAreUrlSourcesOfTheUriString() {
        val source = AlphaTabSource.url(Uri.parse("content://media/documents/song%201.gp"))
        assertEquals(AlphaTabSourceKind.Url, source.kind)
        assertTrue(source.isSameAs(AlphaTabSource.url("content://media/documents/song%201.gp")))
    }

    @Test
    fun openSourcesCompareByFunctionInstance() {
        val open: () -> InputStream = { ByteArrayInputStream(byteArrayOf()) }
        assertTrue(AlphaTabSource.open(open).isSameAs(AlphaTabSource.open(open)))
        assertFalse(AlphaTabSource.open(open).isSameAs(AlphaTabSource.open { ByteArrayInputStream(byteArrayOf()) }))
    }
}
