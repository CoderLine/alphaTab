package net.alphatab.sample

import alphaTab.LayoutMode
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.material3.Button
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Picks one of the two screens; both show the same features with the two Android controls. */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Surface(Modifier.fillMaxSize()) {
                    Column(
                        modifier = Modifier.safeDrawingPadding().padding(24.dp),
                        verticalArrangement = Arrangement.spacedBy(16.dp),
                        horizontalAlignment = Alignment.CenterHorizontally
                    ) {
                        Text(getString(R.string.app_name), style = MaterialTheme.typography.headlineSmall)
                        Button(onClick = { open(ComposeActivity::class.java) }) {
                            Text(getString(R.string.compose_screen))
                        }
                        Button(onClick = { open(ViewActivity::class.java) }) {
                            Text(getString(R.string.view_screen))
                        }
                    }
                }
            }
        }
    }

    private fun open(activity: Class<*>) {
        startActivity(Intent(this, activity))
    }
}

/** The demo score bundled as asset. */
const val DEMO_SCORE = "pachelbel-canon-ensemble.gp"

/** Formats milliseconds as `m:ss`. */
fun formatTime(millis: Double): String {
    val totalSeconds = (millis / 1000).toInt().coerceAtLeast(0)
    return "%d:%02d".format(totalSeconds / 60, totalSeconds % 60)
}

/** Switches between the page and the horizontal layout. */
fun nextLayout(mode: LayoutMode): LayoutMode =
    if (mode == LayoutMode.Horizontal) LayoutMode.Page else LayoutMode.Horizontal
