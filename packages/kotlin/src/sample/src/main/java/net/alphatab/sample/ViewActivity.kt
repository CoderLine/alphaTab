package net.alphatab.sample

import alphaTab.AlphaTabSource
import alphaTab.AlphaTabView
import alphaTab.TrackSelection
import alphaTab.asFlow
import alphaTab.indexes
import alphaTab.url
import alphaTab.synth.PlayerState
import android.content.Intent
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.CheckBox
import android.widget.PopupMenu
import android.widget.TextView
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.updatePadding
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.lifecycleScope
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.flow.conflate
import kotlinx.coroutines.flow.merge
import kotlinx.coroutines.launch

/** The demo with the classic view control, declared in XML. */
class ViewActivity : AppCompatActivity() {
    private lateinit var alphaTab: AlphaTabView

    private val openDocument = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            // keeps the file readable when the view restores its source after a process death
            runCatching {
                contentResolver.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION)
            }
            alphaTab.trackSelection = TrackSelection.first
            alphaTab.source = AlphaTabSource.url(uri)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_view)
        val root = findViewById<View>(R.id.root)
        ViewCompat.setOnApplyWindowInsetsListener(root) { v, insets ->
            val bars = insets.getInsets(WindowInsetsCompat.Type.systemBars())
            v.updatePadding(left = bars.left, top = bars.top, right = bars.right, bottom = bars.bottom)
            insets
        }

        alphaTab = findViewById(R.id.alphaTab)
        val api = alphaTab.api
        val playPause = findViewById<Button>(R.id.playPause)
        val stop = findViewById<Button>(R.id.stop)
        val loop = findViewById<CheckBox>(R.id.loop)
        val time = findViewById<TextView>(R.id.time)
        val title = findViewById<TextView>(R.id.title)

        findViewById<Button>(R.id.open).setOnClickListener { openDocument.launch(arrayOf("*/*")) }
        findViewById<Button>(R.id.tracks).setOnClickListener { showTracks(it) }
        findViewById<Button>(R.id.layout).setOnClickListener {
            api.updateSettings { it.display.layoutMode = nextLayout(it.display.layoutMode) }
        }
        findViewById<Button>(R.id.zoomOut).setOnClickListener {
            api.updateSettings { it.display.scale = (it.display.scale - 0.1).coerceAtLeast(0.5) }
        }
        findViewById<Button>(R.id.zoomIn).setOnClickListener {
            api.updateSettings { it.display.scale = (it.display.scale + 0.1).coerceAtMost(2.0) }
        }
        playPause.setOnClickListener { api.playPause() }
        stop.setOnClickListener { api.stop() }
        loop.isChecked = api.isLooping
        loop.setOnCheckedChangeListener { _, checked -> api.isLooping = checked }

        lifecycleScope.launch {
            repeatOnLifecycle(Lifecycle.State.STARTED) {
                launch {
                    api.scoreLoaded.asFlow().collect { title.text = it.title.ifEmpty { getString(R.string.view_screen) } }
                }
                launch {
                    api.error.asFlow().collect { title.text = it.message }
                }
                launch {
                    playPause.setText(if (api.playerState == PlayerState.Playing) R.string.pause else R.string.play)
                    api.playerStateChanged.asFlow().collect {
                        playPause.setText(if (it.state == PlayerState.Playing) R.string.pause else R.string.play)
                    }
                }
                launch {
                    playPause.isEnabled = api.isReadyForPlayback
                    stop.isEnabled = api.isReadyForPlayback
                    merge(api.midiLoad.asFlow(), api.playerReady.asFlow(), api.soundFontLoaded.asFlow()).collect {
                        playPause.isEnabled = api.isReadyForPlayback
                        stop.isEnabled = api.isReadyForPlayback
                    }
                }
                launch {
                    api.playerPositionChanged.asFlow().conflate().collect {
                        time.text = "${formatTime(it.currentTime)} / ${formatTime(it.endTime)}"
                    }
                }
            }
        }
    }

    private fun showTracks(anchor: View) {
        val score = alphaTab.api.score ?: return
        val selected = buildSet { for (t in alphaTab.api.tracks) add(t.index.toInt()) }
        val menu = PopupMenu(this, anchor)
        for (track in score.tracks) {
            val index = track.index.toInt()
            menu.menu.add(0, index, index, track.name).apply {
                isCheckable = true
                isChecked = index in selected
            }
        }
        menu.setOnMenuItemClickListener { item ->
            val next = if (item.itemId in selected) selected - item.itemId else selected + item.itemId
            if (next.isNotEmpty()) {
                alphaTab.trackSelection = TrackSelection.indexes(next.sorted())
            }
            true
        }
        menu.show()
    }
}
