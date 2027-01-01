package alphaTab.exporter

import alphaTab.Settings
import alphaTab.collections.DoubleList
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import alphaTab.rendering.ScoreRenderer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Before
import org.junit.Test

/** The tests of the core run with a language that has a comma as decimal separator. */
class ExporterLocaleTest {
    @Before
    fun checkLanguage() {
        assertEquals("0,5", String.format("%.1f", 0.5))
    }

    private fun score(): Score =
        ScoreLoader.loadAlphaTex("\\tempo 92.5 . \\track \"A\" { volume 7.5 balance 3.5 } C4.4 D4.4")

    private fun assertFractions(score: Score) {
        assertEquals(7.5, score.tracks[0].playbackInfo.volume, 0.0)
        assertEquals(3.5, score.tracks[0].playbackInfo.balance, 0.0)
    }

    @Test
    fun alphaTexLoadsAgain() {
        val score = ScoreLoader.loadAlphaTex(AlphaTexExporter().exportToString(score(), null))
        assertEquals(92.5, score.tempo, 0.0)
        assertFractions(score)
    }

    @Test
    fun guitarProLoadsAgain() {
        assertFractions(ScoreLoader.loadScoreFromBytes(Gp7Exporter().export(score(), null)))
    }

    @Test
    fun svgHasDecimalPoints() {
        val settings = Settings()
        settings.core.engine = "svg"
        settings.core.enableLazyLoading = false
        val renderer = ScoreRenderer(settings)
        renderer.width = 800.0
        val svg = StringBuilder()
        renderer.partialRenderFinished.on { svg.append(it.renderResult) }
        renderer.renderScore(score(), DoubleList(0.0))
        renderer.destroy()
        assertEquals("<svg", svg.substring(0, 4))
        assertFalse(Regex("=\"-?\\d+,\\d").containsMatchIn(svg))
    }
}
