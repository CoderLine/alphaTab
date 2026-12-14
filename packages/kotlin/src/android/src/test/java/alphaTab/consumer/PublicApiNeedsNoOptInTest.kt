package alphaTab.consumer

import alphaTab.AlphaTabApi
import alphaTab.AlphaTabApiBase
import alphaTab.AlphaTabSource
import alphaTab.AlphaTabState
import alphaTab.AlphaTabView
import alphaTab.Settings
import alphaTab.TrackSelection
import alphaTab.asFlow
import alphaTab.bytes
import alphaTab.indexes
import alphaTab.open
import alphaTab.url
import android.net.Uri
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
        api.applySettings { it.display.scale = 1.5 }
        val scores: Flow<Score> = api.scoreLoaded.asFlow()
        view.attachApi(AlphaTabView.createApi(view.context))
    }

    @Suppress("unused")
    private fun useViewSources(view: AlphaTabView, uri: Uri, data: ByteArray) {
        view.source = AlphaTabSource.url(uri)
        view.source = AlphaTabSource.bytes(data)
        view.source = AlphaTabSource.open { view.context.contentResolver.openInputStream(uri)!! }
        view.trackSelection = TrackSelection.indexes(0, 2)
        view.pauseOnBackground = true
        val state: AlphaTabState = view.state
        state.changed.on { }
    }

    @Suppress("unused")
    private fun useEngine(context: Context, data: ByteArray) {
        val api = AlphaTabApi(context)
        api.handleAudioFocus = false
        api.load(data)
        api.destroy()
    }
}
