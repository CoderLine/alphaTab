package alphaTab.consumer

import alphaTab.AlphaTabApiBase
import alphaTab.AlphaTabView
import alphaTab.Settings
import alphaTab.core.ecmaScript.Uint8Array
import alphaTab.exporter.Gp7Exporter
import alphaTab.importer.ScoreLoader
import alphaTab.model.Score
import org.junit.Assert.assertEquals
import org.junit.Test

/**
 * Written like app code: without any `@OptIn`. It fails to compile when the public API
 * requires consumers to opt into an experimental API.
 */
class PublicApiNeedsNoOptInTest {
    @Test
    fun loadScoreFromBytes() {
        val settings = Settings()
        val score = ScoreLoader.loadAlphaTex("\\title \"Opt-In\" . C4.4 D4.4", settings)
        val data: Uint8Array = Gp7Exporter().export(score, settings)
        val loaded: Score = ScoreLoader.loadScoreFromBytes(data, settings)
        assertEquals("Opt-In", loaded.title)
    }

    // Needs an Android context to run; compiling it is the check.
    @Suppress("unused")
    private fun useView(view: AlphaTabView, score: Score) {
        val api: AlphaTabApiBase<AlphaTabView> = view.api
        api.settings.display.scale = 1.2
        api.renderScore(score)
        api.playPause()
    }
}
