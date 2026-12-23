package alphaTab.core

import alphaTab.Settings
import alphaTab.collections.DoubleList
import alphaTab.exporter.AlphaTexExporter
import alphaTab.exporter.Gp7Exporter
import alphaTab.importer.ScoreLoader
import alphaTab.model.JsonConverter
import alphaTab.model.Score
import alphaTab.rendering.ScoreRenderer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.util.concurrent.Callable
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit

/** Several threads load, copy, export and render scores of their own at the same time. */
class ParallelScoresTest {
    @Test
    fun parallelRoundTripsKeepTheirContent() {
        val expected = (0 until SCORE_COUNT).map { roundTrip(it) }

        val executor = Executors.newFixedThreadPool(8)
        try {
            val results = executor.invokeAll((0 until SCORE_COUNT).map { Callable { roundTrip(it) } }, 60, TimeUnit.SECONDS)
            assertEquals(expected, results.map { it.get() })
        } finally {
            executor.shutdownNow()
        }
        assertEquals(SCORE_COUNT, expected.distinct().size)
    }

    private fun roundTrip(index: Int): String {
        val settings = Settings()
        settings.core.engine = "svg"
        val score = ScoreLoader.loadAlphaTex(createAlphaTex(index), settings)

        val copy = JsonConverter.jsObjectToScore(JsonConverter.scoreToJsObject(score), settings)
        val exported = ScoreLoader.loadScoreFromBytes(Gp7Exporter().export(copy, settings), settings)
        render(exported, settings)

        return AlphaTexExporter().exportToString(exported, settings)
    }

    private fun render(score: Score, settings: Settings) {
        var error: Throwable? = null
        val renderer = ScoreRenderer(settings)
        renderer.width = 800.0
        renderer.error.on { e -> error = e }
        renderer.renderScore(score, DoubleList(0.0))
        renderer.destroy()
        assertNull(error)
    }

    private fun createAlphaTex(index: Int): String {
        val bars = (0 until 12).map { bar ->
            val fret = (index + bar) % 12
            "$fret.3{slur s$bar} ${fret + 2}.3 ${fret + 5}.3{slur s$bar} $fret.4{h} ${fret + 1}.4 -.4 r.8 r.8"
        }
        return "\\title \"$index\" . :8 " + bars.joinToString(" | ")
    }

    private companion object {
        const val SCORE_COUNT = 64
    }
}
