package alphaTab.compose

import alphaTab.TrackSelection
import alphaTab.model.Track
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

class TrackSelectionTest {
    private fun track(index: Int): Track = Track().apply { this.index = index.toDouble() }

    @Test
    fun tracksSelectTheirIndexes() {
        val selection = TrackSelection.tracks(listOf(track(2), track(0)))
        assertEquals(listOf(2.0, 0.0), selection.trackIndexes.toList())
        assertTrue(TrackSelection.tracks(emptyList()).isSameAs(TrackSelection.first))
        assertTrue(selection.isSameAs(TrackSelection.indexes(2, 0)))
    }
}
