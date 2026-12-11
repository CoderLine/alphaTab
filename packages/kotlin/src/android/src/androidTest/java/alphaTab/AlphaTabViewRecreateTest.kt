package alphaTab

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertSame
import org.junit.Test
import org.junit.runner.RunWith
import java.lang.ref.WeakReference
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

class AlphaTabViewTestActivity : AppCompatActivity() {
    lateinit var view: AlphaTabView

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        view = AlphaTabView(this)
        view.id = VIEW_ID
        setContentView(view)
    }

    companion object {
        const val VIEW_ID = 0x7f0a1475
    }
}

@RunWith(AndroidJUnit4::class)
class AlphaTabViewRecreateTest {
    private val tex = "\\title \"Recreate\" \\track \"A\" . C4.4 D4.4 E4.4 F4.4 | C4.1 " +
        "\\track \"B\" . E4.4 F4.4 G4.4 A4.4 | E4.1"

    @Test
    fun recreateKeepsEngineTracksAndPosition() {
        ActivityScenario.launch(AlphaTabViewTestActivity::class.java).use { scenario ->
            val ready = CountDownLatch(1)
            var api: AlphaTabApiBase<AlphaTabView>? = null
            var scoresLoaded = 0
            scenario.onActivity { activity ->
                val a = activity.view.api
                api = a
                a.scoreLoaded.on { scoresLoaded++ }
                a.playerReady.on { ready.countDown() }
                a.tex(tex, alphaTab.collections.DoubleList(1.0))
            }
            ready.await(30, TimeUnit.SECONDS)
            scenario.onActivity { api!!.tickPosition = 960.0 * 2 }

            scenario.recreate()

            scenario.onActivity { activity ->
                val view = activity.view
                assertSame(api, view.api)
                val tracks = view.tracks!!.toList()
                assertEquals(listOf(1.0), tracks.map { it.index })
                assertEquals(960.0 * 2, view.api.tickPosition, 1.0)
                assertEquals(1, scoresLoaded)
                assertNotNull(view.api.score)
            }
        }
    }

    @Test
    fun recreateReleasesThePreviousActivity() {
        ActivityScenario.launch(AlphaTabViewTestActivity::class.java).use { scenario ->
            var previous: WeakReference<AlphaTabViewTestActivity>? = null
            scenario.onActivity { activity ->
                activity.view.api.tex(tex)
                previous = WeakReference(activity)
            }

            scenario.recreate()
            scenario.onActivity { }

            for (i in 0 until 20) {
                if (previous!!.get() == null) {
                    break
                }
                Runtime.getRuntime().gc()
                System.runFinalization()
                Thread.sleep(100)
            }
            assertNull(previous!!.get())
        }
    }
}
