package alphaTab.compose

import alphaTab.AlphaTabApi
import alphaTab.AlphaTabSource
import alphaTab.TrackSelection
import alphaTab.indexes
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalViewConfiguration
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.test.junit4.StateRestorationTester
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performTouchInput
import androidx.lifecycle.ViewModelStore
import androidx.lifecycle.ViewModelStoreOwner
import androidx.lifecycle.viewmodel.compose.LocalViewModelStoreOwner
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotSame
import org.junit.Assert.assertSame
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith

private const val TEX = "\\title \"Compose\" \\track \"A\" . " +
    "C4.4 D4.4 E4.4 F4.4 | C4.1 | C4.4 D4.4 E4.4 F4.4 | C4.1 " +
    "\\track \"B\" . E4.4 F4.4 G4.4 A4.4 | E4.1 | E4.4 F4.4 G4.4 A4.4 | E4.1"

private val LONG_TEX = "\\title \"Long\" . " + (1..60).joinToString(" | ") { "C4.4 D4.4 E4.4 F4.4" }

/** An activity showing an [AlphaTab] whose state survives recreation. */
class AlphaTabTestActivity : ComponentActivity() {
    lateinit var state: AlphaTabComposeState

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            state = rememberAlphaTabComposeState()
            AlphaTab(
                state,
                Modifier.fillMaxSize(),
                source = AlphaTabSource.tex(TEX),
                trackSelection = TrackSelection.indexes(1)
            )
        }
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabRecreateTest {
    @get:Rule
    val rule = createAndroidComposeRule<AlphaTabTestActivity>()

    @Test
    fun recreateKeepsEngineTracksAndPosition() {
        rule.waitUntil(30_000) { rule.activity.state.api.isReadyForPlayback }
        val state = rule.activity.state
        var scoresLoaded = 0
        rule.runOnUiThread {
            state.api.scoreLoaded.on { scoresLoaded++ }
            state.api.tickPosition = 960.0 * 2
        }
        rule.waitForIdle()
        val loadsBefore = scoresLoaded

        rule.activityRule.scenario.recreate()
        rule.waitForIdle()

        val recreated = rule.activity.state
        assertSame(state, recreated)
        rule.runOnUiThread {
            assertEquals(listOf(1.0), recreated.api.tracks.toList().map { it.index })
            assertEquals(960.0 * 2, recreated.api.tickPosition, 1.0)
            assertEquals(loadsBefore, scoresLoaded)
            assertTrue(recreated.api.surface.isAttached)
        }
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabSourceTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun sourceChangeLoadsOnceAndTracksChangeOnlyRenders() {
        var source by mutableStateOf<AlphaTabSource?>(AlphaTabSource.tex(TEX))
        var tracks by mutableStateOf<TrackSelection>(TrackSelection.first)
        var otherState by mutableStateOf(0)
        lateinit var state: AlphaTabComposeState
        rule.setContent {
            state = rememberAlphaTabComposeState()
            // recompositions without a change of source or tracks must not reload
            otherState.toString()
            AlphaTab(state, Modifier.fillMaxSize(), source = source, trackSelection = tracks)
        }
        rule.waitUntil(30_000) { state.api.score != null }

        var scoresLoaded = 0
        var rendersStarted = 0
        rule.runOnUiThread {
            state.api.scoreLoaded.on { scoresLoaded++ }
            state.api.renderStarted.on { rendersStarted++ }
        }
        rule.waitForIdle()
        val firstScore = state.api.score
        val loadsBefore = scoresLoaded

        otherState++
        rule.waitForIdle()
        assertEquals(loadsBefore, scoresLoaded)

        tracks = TrackSelection.indexes(1)
        rule.waitForIdle()
        rule.runOnUiThread {
            assertSame(firstScore, state.api.score)
            assertEquals(listOf(1.0), state.api.tracks.toList().map { it.index })
        }
        assertEquals(loadsBefore, scoresLoaded)
        // the renderer reports the start from its worker, after the UI went idle
        rule.waitUntil(10_000) { rendersStarted > 0 }

        tracks = TrackSelection.indexes(1)
        source = AlphaTabSource.tex(TEX)
        rule.waitForIdle()
        assertEquals(loadsBefore, scoresLoaded)

        source = AlphaTabSource.tex(TEX.replace("Compose", "Changed"))
        rule.waitForIdle()
        rule.waitUntil(30_000) { state.api.score?.title == "Changed" }
        assertEquals(loadsBefore + 1, scoresLoaded)
        rule.runOnUiThread {
            assertNotSame(firstScore, state.api.score)
            assertEquals(listOf(1.0), state.api.tracks.toList().map { it.index })
        }
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabAppOwnedEngineTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun theEngineOfTheAppOutlivesTheComposable() {
        lateinit var state: AlphaTabComposeState
        rule.runOnUiThread { state = AlphaTabComposeState(AlphaTabApi(rule.activity)) }
        var source by mutableStateOf<AlphaTabSource?>(AlphaTabSource.tex(TEX))
        var isShown by mutableStateOf(true)
        try {
            rule.setContent {
                if (isShown) {
                    AlphaTab(state, Modifier.fillMaxSize(), source = source)
                }
            }
            rule.waitUntil(30_000) { state.api.isReadyForPlayback }
            val score = state.api.score

            isShown = false
            rule.waitForIdle()
            rule.runOnUiThread {
                assertFalse(state.api.surface.isAttached)
                assertSame(score, state.api.score)
                assertTrue(state.api.isReadyForPlayback)
            }

            // a destroyed engine would ignore the source
            source = AlphaTabSource.tex(TEX.replace("Compose", "Changed"))
            isShown = true
            rule.waitForIdle()
            rule.waitUntil(30_000) { state.score.value?.title == "Changed" }
            rule.runOnUiThread { assertTrue(state.api.surface.isAttached) }
        } finally {
            rule.runOnUiThread { state.api.destroy() }
        }
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabTouchTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    @Test
    fun theHoldTimeOfTheSettingsStartsTheSelection() {
        lateinit var state: AlphaTabComposeState
        var appTimeout = 0L
        rule.setContent {
            state = rememberAlphaTabComposeState()
            appTimeout = LocalViewConfiguration.current.longPressTimeoutMillis
            AlphaTab(state, Modifier.fillMaxSize().testTag("score"), source = AlphaTabSource.tex(TEX))
        }
        rule.waitUntil(30_000) { state.api.score != null }
        rule.waitForIdle()

        val log = ArrayList<String>()
        rule.runOnUiThread {
            state.api.surface.pointerPressed.on { log.add("down") }
            state.api.surface.pointerReleased.on { log.add("up") }
        }
        for (setting in listOf(null, 100L, 2 * appTimeout)) {
            val time = setting ?: appTimeout
            log.clear()
            rule.runOnUiThread {
                state.api.settings.player.touchHoldTimeInMilliseconds = setting?.toDouble()
            }
            rule.onNodeWithTag("score").performTouchInput {
                down(center)
                advanceEventTime(time - 50)
                move()
            }
            rule.waitForIdle()
            assertEquals(emptyList<String>(), log)
            rule.onNodeWithTag("score").performTouchInput {
                advanceEventTime(60)
                move()
            }
            rule.waitForIdle()
            assertEquals(listOf("down"), log)
            rule.onNodeWithTag("score").performTouchInput { up() }
            rule.waitForIdle()
            assertEquals(listOf("down", "up"), log)
        }
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabStateRestorationTest {
    @get:Rule
    val rule = createAndroidComposeRule<ComponentActivity>()

    private class Owner : ViewModelStoreOwner {
        override val viewModelStore = ViewModelStore()
    }

    @Test
    fun viewStateIsRestoredIntoANewEngine() {
        val owners = ArrayList<Owner>()
        lateinit var state: AlphaTabComposeState
        val tester = StateRestorationTester(rule)
        tester.setContent {
            // a new store per composition: after a process death the ViewModel is gone as well
            val owner = remember { Owner().also { owners.add(it) } }
            CompositionLocalProvider(LocalViewModelStoreOwner provides owner) {
                state = rememberAlphaTabComposeState()
                AlphaTab(state, Modifier.fillMaxSize(), source = AlphaTabSource.tex(LONG_TEX))
            }
        }
        try {
            rule.waitUntil(30_000) { state.api.isReadyForPlayback }
            val first = state
            rule.runOnUiThread {
                first.api.isLooping = true
                first.api.playbackSpeed = 0.5
                first.api.tickPosition = 960.0 * 3
            }
            rule.waitForIdle()

            tester.emulateSavedInstanceStateRestore()
            rule.waitForIdle()

            val restored = state
            assertNotSame(first, restored)
            // the scroll offsets are restored as well, but each render scrolls to the cursor
            rule.waitUntil(30_000) { restored.api.isReadyForPlayback && restored.api.tickPosition > 0 }
            rule.runOnUiThread {
                assertTrue(restored.api.isLooping)
                assertEquals(0.5, restored.api.playbackSpeed, 0.0)
                assertEquals(960.0 * 3, restored.api.tickPosition, 1.0)
            }
        } finally {
            rule.runOnUiThread { owners.forEach { it.viewModelStore.clear() } }
        }
    }
}
