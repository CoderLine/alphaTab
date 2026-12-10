package alphaTab.consumer

import alphaTab.AlphaTabApi
import alphaTab.AlphaTabApiBase
import alphaTab.AlphaTabView
import alphaTab.Settings
import alphaTab.asFlow
import alphaTab.updateSettings
import android.content.Context
import kotlinx.coroutines.flow.Flow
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

        val bytes = ByteArray(data.length.toInt()) { data[it].toInt().toByte() }
        assertEquals("Opt-In", ScoreLoader.loadScoreFromBytes(Uint8Array(bytes), settings).title)
    }

    // Needs an Android context to run; compiling it is the check.
    @Suppress("unused")
    private fun useView(view: AlphaTabView, score: Score) {
        val api: AlphaTabApiBase<AlphaTabView> = view.api
        api.settings.display.scale = 1.2
        api.renderScore(score)
        api.playPause()
        api.updateSettings { display.scale = 1.5 }
        val scores: Flow<Score> = api.scoreLoaded.asFlow()
        view.attachApi(AlphaTabView.createApi(view.context))
    }

    @Suppress("unused")
    private fun useEngine(context: Context, data: ByteArray) {
        val api = AlphaTabApi(context)
        api.handleAudioFocus = false
        api.load(data)
        api.surface.renderSurface.forEachVisibleBitmap { _, _ -> }
        api.destroy()
    }
}
