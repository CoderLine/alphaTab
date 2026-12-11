package alphaTab.compose

import org.junit.Assert.assertEquals
import org.junit.Test

class SourceApplierTest {
    private val tex = AlphaTabSource.Tex("C4.4")

    @Test
    fun firstSourceLoadsWithItsTracks() {
        val applier = SourceApplier()
        assertEquals(
            SourceAction.Load(tex, TrackSelection.All),
            applier.next(tex, TrackSelection.All, hasScore = false)
        )
    }

    @Test
    fun sameValuesAgainDoNothing() {
        val applier = SourceApplier()
        applier.next(tex, TrackSelection.First, hasScore = false)
        assertEquals(SourceAction.None, applier.next(AlphaTabSource.Tex("C4.4"), TrackSelection.First, hasScore = true))
        assertEquals(SourceAction.None, applier.next(tex, TrackSelection.First, hasScore = true))
    }

    @Test
    fun tracksOnlyChangeRendersTheDisplayedScore() {
        val applier = SourceApplier()
        applier.next(tex, TrackSelection.First, hasScore = false)
        assertEquals(
            SourceAction.RenderTracks(TrackSelection.Indexes(1, 2)),
            applier.next(tex, TrackSelection.Indexes(listOf(1, 2)), hasScore = true)
        )
        assertEquals(SourceAction.None, applier.next(tex, TrackSelection.Indexes(1, 2), hasScore = true))
    }

    @Test
    fun tracksChangeWithoutScoreDoesNothing() {
        val applier = SourceApplier()
        applier.next(tex, TrackSelection.First, hasScore = false)
        assertEquals(SourceAction.None, applier.next(tex, TrackSelection.All, hasScore = false))
    }

    @Test
    fun tracksChangeAppliesToScoresLoadedThroughTheApi() {
        val applier = SourceApplier()
        assertEquals(SourceAction.None, applier.next(null, TrackSelection.First, hasScore = false))
        assertEquals(SourceAction.RenderTracks(TrackSelection.All), applier.next(null, TrackSelection.All, hasScore = true))
    }

    @Test
    fun newSourceLoadsAndNullKeepsTheScoreAndTheSource() {
        val applier = SourceApplier()
        applier.next(tex, TrackSelection.First, hasScore = false)
        val other = AlphaTabSource.Asset("song.gp")
        assertEquals(SourceAction.Load(other, TrackSelection.All), applier.next(other, TrackSelection.All, hasScore = true))
        assertEquals(SourceAction.None, applier.next(null, TrackSelection.All, hasScore = true))
        assertEquals(other, applier.appliedSource)
        assertEquals(SourceAction.None, applier.next(other, TrackSelection.All, hasScore = true))
        assertEquals(SourceAction.Load(tex, TrackSelection.All), applier.next(tex, TrackSelection.All, hasScore = true))
    }

    @Test
    fun composableWaitingForItsSourceLoadsNothingWhenItArrives() {
        val applier = SourceApplier()
        val song = AlphaTabSource.Asset("song.gp")
        applier.next(song, TrackSelection.All, hasScore = false)

        // composed again for the state: null until the flow of the app has the source again
        assertEquals(SourceAction.None, applier.next(null, TrackSelection.All, hasScore = true))
        assertEquals(SourceAction.None, applier.next(song, TrackSelection.All, hasScore = true))
    }

    @Test
    fun tracksPassedWithNullApplyToTheDisplayedScore() {
        val applier = SourceApplier()
        applier.next(tex, TrackSelection.First, hasScore = false)
        assertEquals(SourceAction.RenderTracks(TrackSelection.All), applier.next(null, TrackSelection.All, hasScore = true))
        assertEquals(SourceAction.None, applier.next(tex, TrackSelection.All, hasScore = true))
    }

    @Test
    fun bytesCompareByContent() {
        val applier = SourceApplier()
        applier.next(AlphaTabSource.Bytes(byteArrayOf(1, 2, 3)), TrackSelection.First, hasScore = false)
        assertEquals(
            SourceAction.None,
            applier.next(AlphaTabSource.Bytes(byteArrayOf(1, 2, 3)), TrackSelection.First, hasScore = true)
        )
        assertEquals(
            SourceAction.Load(AlphaTabSource.Bytes(byteArrayOf(4)), TrackSelection.First),
            applier.next(AlphaTabSource.Bytes(byteArrayOf(4)), TrackSelection.First, hasScore = true)
        )
    }

    @Test
    fun trackSelectionsMapToTheIndexesOfTheApi() {
        assertEquals(null, TrackSelection.First.toTrackIndexes())
        assertEquals(listOf(-1.0), TrackSelection.All.toTrackIndexes()!!.toList())
        assertEquals(listOf(2.0, 0.0), TrackSelection.Indexes(2, 0).toTrackIndexes()!!.toList())
    }
}
