package net.alphatab.sample

import alphaTab.compose.AlphaTab
import alphaTab.compose.AlphaTabSource
import alphaTab.compose.TrackSelection
import alphaTab.compose.rememberAlphaTabState
import alphaTab.synth.PlayerState
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.BottomAppBar
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.Saver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

/** The demo with the Compose control. */
class ComposeActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                ComposeScreen()
            }
        }
    }
}

private val TracksSaver: Saver<TrackSelection, Any> = Saver(
    save = { (it as? TrackSelection.Indexes)?.indexes?.let(::ArrayList) ?: arrayListOf<Int>() },
    restore = { saved ->
        @Suppress("UNCHECKED_CAST")
        val indexes = saved as List<Int>
        if (indexes.isEmpty()) TrackSelection.First else TrackSelection.Indexes(indexes)
    }
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ComposeScreen() {
    val state = rememberAlphaTabState()
    var source by rememberSaveable(stateSaver = AlphaTabSource.Saver) {
        mutableStateOf<AlphaTabSource?>(AlphaTabSource.Asset(DEMO_SCORE))
    }
    var tracks by rememberSaveable(stateSaver = TracksSaver) { mutableStateOf<TrackSelection>(TrackSelection.First) }

    val context = LocalContext.current
    val openDocument = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            // keeps the file readable when the source is restored after a process death
            runCatching {
                context.contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            source = AlphaTabSource.Uri(uri)
            tracks = TrackSelection.First
        }
    }

    val score by state.score.collectAsStateWithLifecycle()
    val playerState by state.playerState.collectAsStateWithLifecycle()
    val isReady by state.isReadyForPlayback.collectAsStateWithLifecycle()
    val position by state.position.collectAsStateWithLifecycle()
    val error by state.error.collectAsStateWithLifecycle()
    var isLooping by remember { mutableStateOf(state.api.isLooping) }
    var showTracks by remember { mutableStateOf(false) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        error?.message ?: score?.title?.ifEmpty { null } ?: stringResource(R.string.compose_screen),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                },
                actions = {
                    TextButton(onClick = { openDocument.launch(arrayOf("*/*")) }) {
                        Text(stringResource(R.string.open))
                    }
                    Box {
                        TextButton(onClick = { showTracks = true }) { Text(stringResource(R.string.tracks)) }
                        DropdownMenu(expanded = showTracks, onDismissRequest = { showTracks = false }) {
                            val selected = buildSet { for (t in state.api.tracks) add(t.index.toInt()) }
                            score?.tracks?.forEach { track ->
                                val index = track.index.toInt()
                                DropdownMenuItem(
                                    text = { Text(track.name) },
                                    leadingIcon = { Checkbox(checked = index in selected, onCheckedChange = null) },
                                    onClick = {
                                        val next = if (index in selected) selected - index else selected + index
                                        if (next.isNotEmpty()) {
                                            tracks = TrackSelection.Indexes(next.sorted())
                                        }
                                        showTracks = false
                                    }
                                )
                            }
                        }
                    }
                    TextButton(onClick = { state.updateSettings { display.layoutMode = nextLayout(display.layoutMode) } }) {
                        Text(stringResource(R.string.layout))
                    }
                    TextButton(onClick = { state.updateSettings { display.scale = (display.scale - 0.1).coerceAtLeast(0.5) } }) {
                        Text(stringResource(R.string.zoom_out))
                    }
                    TextButton(onClick = { state.updateSettings { display.scale = (display.scale + 0.1).coerceAtMost(2.0) } }) {
                        Text(stringResource(R.string.zoom_in))
                    }
                }
            )
        },
        bottomBar = {
            BottomAppBar {
                TextButton(enabled = isReady, onClick = { state.playPause() }, modifier = Modifier.testTag("playPause")) {
                    Text(stringResource(if (playerState == PlayerState.Playing) R.string.pause else R.string.play))
                }
                TextButton(enabled = isReady, onClick = { state.stop() }) {
                    Text(stringResource(R.string.stop))
                }
                FilterChip(
                    selected = isLooping,
                    onClick = {
                        isLooping = !isLooping
                        state.api.isLooping = isLooping
                    },
                    label = { Text(stringResource(R.string.loop)) }
                )
                val current = position
                Text(
                    if (current == null) "" else "${formatTime(current.currentTime)} / ${formatTime(current.endTime)}",
                    modifier = Modifier.padding(horizontal = 16.dp)
                )
            }
        }
    ) { padding ->
        AlphaTab(
            state = state,
            modifier = Modifier.padding(padding).fillMaxSize(),
            source = source,
            tracks = tracks
        )
    }
}
